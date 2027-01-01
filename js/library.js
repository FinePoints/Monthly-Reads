(function () {
  const templateStore = 'savedTemplates';
  const legacyTemplateKey = 'monthly_reads_saved_templates_v2';

  function readLegacyTemplates() {
    try {
      const entries = JSON.parse(localStorage.getItem(legacyTemplateKey) || '[]');
      return Array.isArray(entries)
        ? entries.filter((entry) => typeof entry?.name === 'string' && entry.customTemplate?.image)
        : [];
    } catch {
      return [];
    }
  }

  function openLibrary() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('monthly-reads-library', 4);
      request.onupgradeneeded = (event) => {
        if (event.oldVersion < 1) request.result.createObjectStore('reads', { keyPath: 'id' });
        if (event.oldVersion < 2) request.result.createObjectStore('wrapUpImages', { keyPath: 'id', autoIncrement: true });
        if (event.oldVersion < 3) request.result.createObjectStore('drafts');
        if (event.oldVersion < 4) {
          const store = request.result.createObjectStore(templateStore, { keyPath: 'id', autoIncrement: true });
          for (const entry of readLegacyTemplates().reverse()) {
            const { name, customTemplate, cornerRadius } = entry;
            store.add({ name, customTemplate, cornerRadius });
          }
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function runTransaction(db, mode, operation, stores) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(stores, mode);
      const result = operation(typeof stores === 'string' ? transaction.objectStore(stores) : transaction);
      transaction.oncomplete = () => resolve(result?.result);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  async function transact(mode, operation, stores = 'reads') {
    const db = await openLibrary();
    try {
      return await runTransaction(db, mode, operation, stores);
    } finally {
      db.close();
    }
  }

  async function openDraftStorage() {
    const db = await openLibrary();
    db.onversionchange = () => db.close();
    return {
      load: () => runTransaction(db, 'readonly', (store) => store.get('current'), 'drafts'),
      save: (draft) => runTransaction(db, 'readwrite', (store) => {
        store.put(draft, 'current');
        if (draft.id) store.put(draft, draft.id);
      }, 'drafts'),
      list: async () => {
        const drafts = await runTransaction(db, 'readonly', (store) => store.getAll(), 'drafts');
        const unique = new Map(drafts.filter((draft) => draft.id).map((draft) => [draft.id, draft]));
        return [...unique.values()].sort((a, b) => b.savedAt - a.savedAt);
      },
    };
  }

  function hex(bytes) {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  async function makeRecord(item) {
    const id = item.libraryReadId || hex(new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(item.image))
    ));
    const record = {
      id,
      image: item.image,
      title: item.title || 'Untitled read',
      author: item.author || '',
      rating: item.rating || 0,
      spice: item.spice || 0,
      savedAt: Date.now(),
    };
    if (Array.isArray(item.authors) && item.authors.length) record.authors = item.authors;
    if (typeof item.description === 'string' && item.description) record.description = item.description;
    if (Array.isArray(item.genres) && item.genres.length) record.genres = item.genres;
    if (typeof item.isbn === 'string' && item.isbn) record.isbn = item.isbn;
    if (item.totalPages || item.isbn) {
      const fmt = validEditionFormats.includes(item.format) ? item.format : 'print';
      const editionId = item.isbn ? `${fmt}-${item.isbn}` : fmt;
      const edition = {
        id: editionId,
        format: fmt,
        ...(item.isbn ? { isbn: item.isbn } : {}),
        ...(item.image ? { coverImage: item.image } : {}),
        ...(item.totalPages ? { totalPages: item.totalPages } : {}),
      };
      record.editionId = editionId;
      record.edition = edition;
      record.editions = [edition];
    }
    return record;
  }

  const backupStores = ['reads', 'drafts', 'wrapUpImages'];
  const validMonth = (value) => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
  const validDate = (value) => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  const validTimestamp = (value) => Number.isFinite(value) && value >= 0 && value <= 253402300799999;
  const validImage = (value) => typeof value === 'string' && /^(?:https?:\/\/|data:image\/[a-z0-9.+-]+[;,])/i.test(value);
  const inRange = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
  const uniqueDates = (dates) => [...new Set(dates)].sort().reverse();
  const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });

  function validateTemplate(template) {
    if (!template || !validImage(template.image) || typeof template.name !== 'string'
      || !template.width || !inRange(template.width, 100000)
      || !template.height || !inRange(template.height, 100000)
      || !Array.isArray(template.slots) || template.slots.some((slot) => !slot
        || ['x', 'y', 'w', 'h'].some((key) => !Number.isFinite(slot[key]) || slot[key] < 0 || slot[key] > 1)
        || !slot.w || !slot.h)) {
      throw new Error('Invalid template');
    }
    const { image, name, width, height, slots, drawBehind, detectLabel } = template;
    return { image, name, width, height,
      ...(template.exportLongEdge === 3840 ? { exportLongEdge: 3840 } : {}),
      slots: slots.map(({ x, y, w, h }) => ({ x, y, w, h })),
      drawBehind: Boolean(drawBehind), detectLabel: typeof detectLabel === 'string' ? detectLabel : '' };
  }

  const validEditionFormats = ['print', 'digital', 'audiobook'];
  const validPacings = ['slow', 'medium', 'fast'];
  const validWarningSeverities = ['minor', 'moderate', 'graphic'];
  const validShelfStatuses = ['to_read', 'currently_reading', 'read', 'finished', 'dnf'];
  const validProgressUnits = ['page', 'minutes', 'percent'];

  function validateProgressLog(entry, fallbackBookId = '') {
    if (!entry || typeof entry !== 'object') return null;
    if (!validProgressUnits.includes(entry.unit)) return null;
    if (!inRange(entry.value, 50000)) return null;
    if (!validTimestamp(entry.timestamp)) return null;
    const result = {
      id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim().slice(0, 80) : 'pl-' + entry.timestamp,
      bookId: typeof entry.bookId === 'string' && entry.bookId.trim() ? entry.bookId.trim() : fallbackBookId,
      timestamp: entry.timestamp,
      value: entry.value,
      unit: entry.unit,
    };
    if (typeof entry.note === 'string' && entry.note.trim()) result.note = entry.note.trim().slice(0, 1000);
    if (typeof entry.quote === 'string' && entry.quote.trim()) result.quote = entry.quote.trim().slice(0, 1000);
    return result;
  }

  function normalizeShelfStatus(status) {
    if (status === 'to_read' || status === 'currently_reading' || status === 'dnf') return status;
    return 'read';
  }

  function validateContentWarning(cw, fallbackBookId = '') {
    if (!cw || typeof cw !== 'object') return null;
    const label = typeof cw.label === 'string' ? cw.label.trim().slice(0, 100) : '';
    if (!label || !validWarningSeverities.includes(cw.severity)) return null;
    const votes = Number.isInteger(cw.votes) && cw.votes >= 1 && cw.votes <= 1000000 ? cw.votes : 1;
    const bookId = typeof cw.bookId === 'string' && cw.bookId.trim() ? cw.bookId.trim() : fallbackBookId;
    return { bookId, label, severity: cw.severity, votes };
  }

  function validateEdition(ed) {
    if (!ed || typeof ed !== 'object') return null;
    if (!validEditionFormats.includes(ed.format)) return null;
    const result = { format: ed.format };
    if (typeof ed.id === 'string' && ed.id.trim()) result.id = ed.id.slice(0, 64);
    if (typeof ed.isbn === 'string' && /^(?:\d{13}|\d{9}[\dX])$/i.test(ed.isbn)) result.isbn = ed.isbn;
    if (typeof ed.coverImage === 'string' && validImage(ed.coverImage)) result.coverImage = ed.coverImage;
    if (inRange(ed.totalPages, 20000) && ed.totalPages > 0) result.totalPages = ed.totalPages;
    if (inRange(ed.totalAudioMinutes, 50000) && ed.totalAudioMinutes > 0) result.totalAudioMinutes = ed.totalAudioMinutes;
    return result;
  }

  function validateRead(read) {
    if (!read || typeof read.id !== 'string' || !/^[a-f0-9]{64}$/.test(read.id)
      || typeof read.title !== 'string' || !read.title.trim() || (read.image !== '' && !validImage(read.image))
      || !Number.isFinite(read.rating) || read.rating < 0 || read.rating > 5
      || !inRange(read.spice, 5) || !validTimestamp(read.savedAt)
      || (read.finishedOn && !validDate(read.finishedOn))
      || (read.startedOn && !validDate(read.startedOn))
      || (read.rereadDates !== undefined && (!Array.isArray(read.rereadDates) || !read.rereadDates.every(validDate)))) {
      throw new Error('Invalid read');
    }
    const { id, image, title, rating, spice, savedAt } = read;
    const result = { id, image, title, rating, spice, savedAt };
    for (const key of ['author', 'series', 'notes', 'finishedOn', 'startedOn', 'dnfReason', 'description', 'review', 'userId', 'editionId']) {
      if (typeof read[key] === 'string') result[key] = read[key];
    }
    for (const key of ['seriesNumber', 'seriesTotal', 'upNextRank']) {
      if (inRange(read[key], 999) && read[key] > 0) result[key] = read[key];
    }
    if (inRange(read.dnfStopValue, 20000) && read.dnfStopValue > 0) result.dnfStopValue = read.dnfStopValue;
    if (read.dnfStopUnit === 'page' || read.dnfStopUnit === 'percent') result.dnfStopUnit = read.dnfStopUnit;
    if (Array.isArray(read.authors)) {
      const authors = read.authors.filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim()).slice(0, 20);
      if (authors.length) result.authors = authors;
    }
    for (const key of ['genres', 'moods', 'tags']) {
      if (Array.isArray(read[key])) {
        const list = [...new Set(read[key].filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim()))].slice(0, 30);
        if (list.length) result[key] = list;
      }
    }
    if (validPacings.includes(read.pacing)) result.pacing = read.pacing;
    const activeEdition = validateEdition(read.edition);
    if (activeEdition) result.edition = activeEdition;
    if (Array.isArray(read.editions)) {
      const editions = read.editions.map(validateEdition).filter(Boolean).slice(0, 10);
      if (editions.length) result.editions = editions;
    }
    if (Array.isArray(read.contentWarnings)) {
      const contentWarnings = read.contentWarnings.map((cw) => validateContentWarning(cw, id)).filter(Boolean).slice(0, 50);
      if (contentWarnings.length) result.contentWarnings = contentWarnings;
    }
    if (Array.isArray(read.progressLogs)) {
      const progressLogs = read.progressLogs
        .map((pl) => validateProgressLog(pl, id))
        .filter(Boolean)
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, 200);
      if (progressLogs.length) result.progressLogs = progressLogs;
    }
    if (typeof read.reread === 'boolean') result.reread = read.reread;
    if (typeof read.owned === 'boolean') result.owned = read.owned;
    if (read.rereadDates?.length) result.rereadDates = uniqueDates(read.rereadDates);
    if (validShelfStatuses.includes(read.readingStatus)) result.readingStatus = read.readingStatus;
    if (typeof read.dateUnknown === 'boolean') result.dateUnknown = read.dateUnknown;
    if (typeof read.isbn === 'string' && /^(?:\d{13}|\d{9}[\dX])$/i.test(read.isbn)) result.isbn = read.isbn;
    if (typeof read.coverConfirmed === 'boolean') result.coverConfirmed = read.coverConfirmed;
    if (validTimestamp(read.updatedAt)) result.updatedAt = read.updatedAt;
    return result;
  }

  function validateDraft(draft) {
    const state = draft?.state;
    if (!state || !validTimestamp(draft.savedAt) || !Array.isArray(state.items)
      || !inRange(state.cols, 6) || !state.cols || !inRange(state.rows, 6) || !state.rows
      || !['book', 'square'].includes(state.coverShape) || !inRange(state.cornerRadius, 100)) {
      throw new Error('Invalid draft');
    }
    const items = state.items.map((item) => {
      if (item == null) return null;
      if ((item.image && !validImage(item.image)) || (item.title != null && typeof item.title !== 'string')
        || !Number.isFinite(item.rating ?? 0) || (item.rating ?? 0) < 0 || (item.rating ?? 0) > 5
        || !inRange(item.spice ?? 0, 5)) throw new Error('Invalid draft item');
      return { image: item.image || '', title: item.title || '', author: typeof item.author === 'string' ? item.author : '',
        rating: item.rating ?? 0, spice: item.spice ?? 0,
        libraryReadId: typeof item.libraryReadId === 'string' && /^[a-f0-9]{64}$/.test(item.libraryReadId)
          ? item.libraryReadId : undefined };
    });
    return {
      id: typeof draft.id === 'string' && /^[a-z0-9-]{1,100}$/.test(draft.id) && draft.id !== 'current'
        ? draft.id : 'restored-' + draft.savedAt,
      name: typeof draft.name === 'string' && draft.name.trim() ? draft.name : 'Recovered wrap-up',
      month: validMonth(draft.month) ? draft.month : window.WrapUp.localDay(draft.savedAt).slice(0, 7),
      savedAt: draft.savedAt,
      selectedSlot: inRange(draft.selectedSlot, 4096) ? draft.selectedSlot : 0,
      state: {
        cols: state.cols, rows: state.rows, coverShape: state.coverShape, cornerRadius: state.cornerRadius,
        showRatings: Boolean(state.showRatings), showSpice: Boolean(state.showSpice),
        customTemplate: state.customTemplate == null ? null : validateTemplate(state.customTemplate),
        items,
      },
    };
  }

  function validateFinishedImage(entry) {
    if (!entry || typeof entry.title !== 'string' || !validTimestamp(entry.savedAt)
      || typeof entry.dataUrl !== 'string' || !/^data:image\/(png|jpeg);base64,[a-z0-9+/]+=*$/i.test(entry.dataUrl)) {
      throw new Error('Invalid finished image');
    }
    const [, type, content] = /^data:(image\/(?:png|jpeg));base64,(.*)$/i.exec(entry.dataUrl);
    const image = new Blob([Uint8Array.from(atob(content), (character) => character.charCodeAt(0))], { type });
    const extension = type === 'image/jpeg' ? 'jpg' : 'png';
    return {
      title: entry.title,
      savedAt: entry.savedAt,
      month: validMonth(entry.month) ? entry.month : window.WrapUp.localDay(entry.savedAt).slice(0, 7),
      backupId: typeof entry.backupId === 'string' ? entry.backupId : 'legacy-' + entry.savedAt + '-' + entry.id,
      filename: typeof entry.filename === 'string' && /^[a-z0-9-]+\.(png|jpg)$/i.test(entry.filename)
        ? entry.filename : 'monthly-reads-wrap-up.' + extension,
      image,
    };
  }

  function parseBackup(text) {
    const backup = JSON.parse(text);
    if (backup?.format === 'monthly-reads-library' && backup.version === 1 && Array.isArray(backup.reads)) {
      return { reads: backup.reads.map(validateRead), drafts: [], wrapUpImages: [], templates: [] };
    }
    if (backup?.format !== 'monthly-reads-app' || backup.version !== 2
      || [...backupStores, 'templates'].some((key) => !Array.isArray(backup[key]))) {
      throw new Error('Unsupported backup');
    }

    return {
      reads: backup.reads.map(validateRead),
      drafts: backup.drafts.map(validateDraft),
      wrapUpImages: backup.wrapUpImages.map(validateFinishedImage),
      templates: backup.templates.map((entry) => {
        if (!entry || typeof entry.name !== 'string' || !inRange(entry.cornerRadius ?? 0, 100)) {
          throw new Error('Invalid saved template');
        }
        return { name: entry.name, cornerRadius: entry.cornerRadius ?? 0, customTemplate: validateTemplate(entry.customTemplate) };
      }),
    };
  }

  function backupImageId(entry) {
    return entry.backupId || 'legacy-' + entry.savedAt + '-' + entry.id;
  }

  async function readFullBackup() {
    const stores = [...backupStores, templateStore];
    const records = await transact('readonly', (transaction) => {
      const requests = Object.fromEntries(stores.map((store) => [store, transaction.objectStore(store).getAll()]));
      return { get result() {
        return Object.fromEntries(stores.map((store) => [store, requests[store].result]));
      } };
    }, stores);
    const drafts = new Map();
    for (const draft of records.drafts) {
      if (!draft.state.customTemplate && !draft.id) continue;
      const key = draft.id || 'restored-' + draft.savedAt;
      const previous = drafts.get(key);
      if (!previous || draft.savedAt >= previous.savedAt) drafts.set(key, { ...draft, id: key });
    }
    const wrapUpImages = await Promise.all(records.wrapUpImages.map(async ({ image, ...entry }) => {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(image);
      });
      return { ...entry, backupId: backupImageId(entry), dataUrl };
    }));
    const templates = records[templateStore].reverse().map(({ id, ...entry }) => entry);
    return { reads: records.reads, drafts: [...drafts.values()], wrapUpImages, templates };
  }

  async function mergeBackup(backup) {
    let added = 0;
    let skipped = 0;
    let rereadsAdded = 0;
    let progressAdded = 0;
    await transact('readwrite', (transaction) => {
      for (const storeName of backupStores) {
        const store = transaction.objectStore(storeName);
        const images = storeName === 'wrapUpImages';
        const books = storeName === 'reads';
        const request = images || books ? store.getAll() : store.getAllKeys();
        request.onsuccess = () => {
          const known = new Map(request.result.map((entry) => [
            images ? backupImageId(entry) : books ? entry.id : entry,
            entry,
          ]));
          for (const entry of backup[storeName]) {
            const id = images ? entry.backupId : entry.id;
            if (known.has(id)) {
              if (books && (entry.rereadDates?.length || entry.progressLogs?.length)) {
                const current = known.get(id);
                if (current.userId && entry.userId && current.userId !== entry.userId) {
                  skipped++;
                  continue;
                }
                const previous = current.rereadDates || [];
                const rereadDates = uniqueDates([...previous, ...(entry.rereadDates || [])]);
                const existingLogs = current.progressLogs || [];
                const logsById = new Map(existingLogs.map((log) => [log.id, log]));
                for (const log of entry.progressLogs || []) {
                  if (!logsById.has(log.id)) logsById.set(log.id, log);
                }
                const progressLogs = [...logsById.values()].sort((a, b) => b.timestamp - a.timestamp);
                const restoredLogs = logsById.size - existingLogs.length;
                if (rereadDates.length > previous.length || restoredLogs) {
                  const updated = { ...current, rereadDates, progressLogs, updatedAt: Date.now() };
                  store.put(updated);
                  known.set(id, updated);
                  rereadsAdded += rereadDates.length - previous.length;
                  progressAdded += restoredLogs;
                  continue;
                }
              }
              skipped++;
              continue;
            }
            if (storeName === 'drafts') store.add(entry, id);
            else store.add(entry);
            known.set(id, entry);
            added++;
          }
        };
      }
      const templates = transaction.objectStore(templateStore);
      const existing = templates.getAll();
      existing.onsuccess = () => {
        const key = (entry) => JSON.stringify([
          entry.name, entry.customTemplate.image, entry.customTemplate.slots, entry.cornerRadius ?? 0,
        ]);
        const known = new Set(existing.result.map(key));
        for (const entry of [...backup.templates].reverse()) {
          const fingerprint = key(entry);
          if (known.has(fingerprint)) {
            skipped++;
            continue;
          }
          templates.add(entry);
          known.add(fingerprint);
          added++;
        }
      };
    }, [...backupStores, templateStore]);
    return { added, skipped, rereadsAdded, progressAdded };
  }

  function bindWrapUpImages(refreshShelf) {
    const status = document.getElementById('wrapUpImageStatus');
    const grid = document.getElementById('savedWrapUpImages');
    const dialog = document.getElementById('savedWrapUpDialog');
    const heading = document.getElementById('savedWrapUpHeading');
    const fullPreview = document.getElementById('savedWrapUpPreview');
    const fullDownload = document.getElementById('savedWrapUpDownload');
    let previewUrl = '';

    dialog.addEventListener('close', () => {
      URL.revokeObjectURL(previewUrl);
      previewUrl = '';
      fullPreview.removeAttribute('src');
      fullDownload.removeAttribute('href');
    });

    let imageUrls = [];
    let images = [];

    function renderImages(month) {
      const saved = images.filter((entry) => !month || imageMonth(entry) === month);
      imageUrls.forEach((url) => URL.revokeObjectURL(url));
      imageUrls = [];
      status.classList.toggle('library-empty-note', !saved.length);
      status.textContent = saved.length ? `${saved.length} saved ${saved.length === 1 ? 'wrap-up' : 'wrap-ups'}`
        : images.length ? 'No finished wrap-ups for this month.' : 'Download or share a wrap-up to save it here.';
      grid.replaceChildren(...saved.map((entry) => {
        const card = document.createElement('article');
        card.className = 'library-card';
        const url = URL.createObjectURL(entry.image);
        imageUrls.push(url);
        const preview = document.createElement('img');
        preview.src = url;
        preview.alt = '';
        preview.loading = 'lazy';
        const title = document.createElement('h3');
        title.textContent = entry.title;
        const date = document.createElement('p');
        date.className = 'library-card-byline';
        date.textContent = new Date(entry.savedAt).toLocaleDateString();
        const download = document.createElement('a');
        download.className = 'btn btn-secondary btn-sm library-download';
        download.href = url;
        const extension = entry.image.type === 'image/jpeg' ? 'jpg' : 'png';
        download.download = entry.filename || `monthly-reads-wrap-up-${entry.id}.${extension}`;
        download.textContent = extension === 'jpg' ? 'Download JPG' : 'Download PNG';
        const openPreview = document.createElement('button');
        openPreview.type = 'button';
        openPreview.className = 'library-cover-button';
        openPreview.setAttribute('aria-label', `Preview ${entry.title}`);
        openPreview.append(preview, title);
        openPreview.addEventListener('click', () => {
          previewUrl = URL.createObjectURL(entry.image);
          heading.textContent = entry.title;
          fullPreview.src = previewUrl;
          fullDownload.href = previewUrl;
          fullDownload.download = download.download;
          fullDownload.textContent = download.textContent;
          dialog.showModal();
        });
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn btn-ghost btn-sm';
        remove.textContent = 'Delete';
        remove.setAttribute('aria-label', `Delete saved image for ${entry.title}`);
        remove.addEventListener('click', async () => {
          if (!window.confirm('Remove this finished image from your library?')) return;
          try {
            await transact('readwrite', (store) => { store.delete(entry.id); }, 'wrapUpImages');
            await refreshShelf();
          } catch {
            status.textContent = 'Could not remove this image.';
          }
        });
        const actions = document.createElement('div');
        actions.className = 'library-card-actions';
        actions.append(download, remove);
        card.append(openPreview, date, actions);
        return card;
      }));
    }

    async function loadImages() {
      images = await transact('readonly', (store) => store.getAll(), 'wrapUpImages');
      images.sort((a, b) => b.savedAt - a.savedAt || b.id - a.id);
      return images;
    }

    return { loadImages, renderImages };
  }

  function readMonth(read) {
    if (['to_read', 'currently_reading'].includes(read.readingStatus)) return '';
    return (read.finishedOn || (read.dateUnknown ? '' : window.WrapUp.localDay(read.savedAt))).slice(0, 7);
  }

  function imageMonth(image) {
    return image.month || window.WrapUp.localDay(image.savedAt).slice(0, 7);
  }

  function isFinished(read) {
    return normalizeShelfStatus(read.readingStatus) === 'read';
  }

  function renderSeries(reads, browseSeries) {
    const list = document.getElementById('seriesList');
    const groups = new Map();
    for (const read of reads) {
      if (!read.series) continue;
      const key = read.series.toLocaleLowerCase();
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(read);
    }

    list.replaceChildren();
    if (!groups.size) {
      const empty = document.createElement('p');
      empty.className = 'muted-hint';
      empty.textContent = 'Add a series in Book Details to track your progress.';
      list.append(empty);
      return;
    }

    for (const books of [...groups.values()].sort((a, b) => a[0].series.localeCompare(b[0].series))) {
      const card = document.createElement('article');
      const title = document.createElement('strong');
      title.textContent = books[0].series;
      const finished = books.filter(isFinished);
      const completed = new Set(finished.map((book) => book.seriesNumber).filter(Boolean));
      const total = Math.max(...books.map((book) => Math.max(book.seriesTotal || 0, book.seriesNumber || 0)));
      const hasTotal = books.some((book) => book.seriesTotal);
      let next = 1;
      while (completed.has(next)) next++;
      const progress = document.createElement('p');
      if (!completed.size && !hasTotal) {
        progress.textContent = `${finished.length} of ${books.length} saved books finished`;
      } else if (hasTotal && next > total) {
        progress.textContent = `Series complete · ${total} of ${total} finished`;
      } else {
        progress.textContent = hasTotal ? `${completed.size} of ${total} finished` : `${completed.size} numbered reads`;
        progress.textContent += ` · Next unread: Book ${next}`;
      }
      const browse = document.createElement('button');
      browse.type = 'button';
      browse.className = 'btn btn-secondary btn-sm';
      browse.textContent = `View ${books.length} ${books.length === 1 ? 'book' : 'books'}`;
      browse.setAttribute('aria-label', `View books in ${books[0].series}`);
      browse.addEventListener('click', () => browseSeries(books[0].series));
      card.append(title, progress, browse);
      list.append(card);
    }
  }

  function bindLibrary({ addToWrapUp, onTemplatesChanged }) {
    const { loadImages, renderImages } = bindWrapUpImages(() => refreshShelf());
    const monthPicker = document.getElementById('shelfMonth');
    const wrapUpMonth = document.getElementById('wrapUpMonth');
    const readStatus = document.getElementById('shelfStatus');
    const starsFilter = document.getElementById('shelfStars');
    const spiceFilter = document.getElementById('shelfSpice');
    const commonRatings = [1, 2, 2.5, 3, 3.5, 4, 4.5, 5];
    for (let spice = 1; spice <= 5; spice++) {
      spiceFilter.add(new Option(String(spice), String(spice)));
    }
    window.WrapUp.bindReports({
      getData: async () => {
        const [savedReads, images] = await Promise.all([transact('readonly', (store) => store.getAll()), loadImages()]);
        const month = document.getElementById('libraryWrapups').hidden ? monthPicker.value : wrapUpMonth.value;
        return { reads: savedReads.filter(isFinished), images, month };
      },
      readMonth,
      imageMonth,
    });
    const detailsDialog = document.getElementById('readDetailsDialog');
    const detailsForm = document.getElementById('readDetailsForm');
    const detailsStatus = document.getElementById('readDetailsStatus');
    const detailsRatings = document.getElementById('readDetailsRatings');
    const rereadHistory = document.getElementById('rereadHistory');
    const rereadForm = document.getElementById('rereadForm');
    const rereadOn = rereadForm.elements.rereadOn;
    const rereadStatus = document.getElementById('rereadStatus');
    const rereadList = document.getElementById('rereadDates');
    let editingRead;
    let pendingDetailsCover = '';
    let pendingContentWarnings = [];
    let pendingProgressLogs = [];
    let savingReread = false;
    let savingDetails = false;
    let lookupRevision = 0;
    const detailsCoverBtn = document.getElementById('detailsCoverBtn');
    const detailsCoverInput = document.getElementById('detailsCoverInput');
    const detailsCoverName = document.getElementById('detailsCoverName');
    const saveReadDetailsBtn = document.getElementById('saveReadDetailsBtn');
    const cwLabelInput = document.getElementById('cwLabelInput');
    const cwSeveritySelect = document.getElementById('cwSeveritySelect');
    const addCwBtn = document.getElementById('addCwBtn');
    const cwList = document.getElementById('cwList');
    const cwSummary = document.getElementById('contentWarningsSummary');
    const sharedWarnings = document.getElementById('sharedWarnings');
    const sharedWarningsStatus = document.getElementById('sharedWarningsStatus');
    const sharedWarningsList = document.getElementById('sharedWarningsList');
    const shareWarningBtn = document.getElementById('shareWarningBtn');
    let warningRequest = 0;
    const progressValueInput = document.getElementById('progressValueInput');
    const progressUnitSelect = document.getElementById('progressUnitSelect');
    const progressNoteInput = document.getElementById('progressNoteInput');
    const progressQuoteInput = document.getElementById('progressQuoteInput');
    const addProgressLogBtn = document.getElementById('addProgressLogBtn');
    const progressLogList = document.getElementById('progressLogList');
    const progressLogSummary = document.getElementById('progressLogSummary');
    const detailsIsbnLookup = document.getElementById('detailsIsbnLookup');
    const lookupIsbnBtn = document.getElementById('lookupIsbnBtn');
    const detailsIsbnStatus = document.getElementById('detailsIsbnStatus');
    const detailsBookResults = document.getElementById('detailsBookResults');

    // Yearly Goals & Opt-in Daily Reading Streak
    const GOALS_STORAGE_KEY = 'monthly_reads_goals_streak_v1';
    const goalsDialog = document.getElementById('goalsDialog');
    const goalsForm = document.getElementById('goalsForm');
    const goalsBannerTitle = document.getElementById('goalsBannerTitle');
    const goalsBannerHint = document.getElementById('goalsBannerHint');
    const goalsProgressGrid = document.getElementById('goalsProgressGrid');
    const logStreakTodayBtn = document.getElementById('logStreakTodayBtn');
    const openGoalsBtn = document.getElementById('openGoalsBtn');

    function goalsStorageKey(uid) {
      return uid ? GOALS_STORAGE_KEY + ':' + uid : GOALS_STORAGE_KEY;
    }

    function loadLocalGoalsState(uid) {
      const year = new Date().getFullYear();
      const fallback = {
        goals: { year, booksTarget: 0, pagesTarget: 0, hoursTarget: 0 },
        streak: { enabled: false, days: [], longest: 0 },
      };
      try {
        const raw = localStorage.getItem(goalsStorageKey(uid));
        if (!raw) return fallback;
        const parsed = JSON.parse(raw);
        return {
          goals: { ...fallback.goals, ...(parsed.goals || {}), year },
          streak: {
            enabled: Boolean(parsed.streak?.enabled),
            days: Array.isArray(parsed.streak?.days) ? parsed.streak.days : [],
            longest: Number(parsed.streak?.longest) || 0,
          },
        };
      } catch {
        return fallback;
      }
    }

    let goalsUid = null;
    let goalsState = loadLocalGoalsState(goalsUid);

    function saveLocalGoalsState() {
      try {
        localStorage.setItem(goalsStorageKey(goalsUid), JSON.stringify(goalsState));
      } catch {}
    }

    function prevDayStr(dayStr) {
      const d = new Date(dayStr + 'T12:00:00Z');
      d.setUTCDate(d.getUTCDate() - 1);
      return d.toISOString().slice(0, 10);
    }

    function computeStreakStats(days) {
      const unique = [...new Set((days || []).filter(validDate))].sort().reverse();
      const daySet = new Set(unique);
      const today = window.WrapUp.localDay();
      const yesterday = prevDayStr(today);
      const loggedToday = daySet.has(today);

      let current = 0;
      let cursor = loggedToday ? today : daySet.has(yesterday) ? yesterday : null;
      while (cursor && daySet.has(cursor)) {
        current++;
        cursor = prevDayStr(cursor);
      }

      // Compute longest historical streak
      let longest = 0;
      const asc = [...daySet].sort();
      let run = 0;
      for (let i = 0; i < asc.length; i++) {
        if (i > 0 && prevDayStr(asc[i]) === asc[i - 1]) run++;
        else run = 1;
        if (run > longest) longest = run;
      }
      return { current, longest: Math.max(longest, goalsState.streak.longest || 0), loggedToday };
    }

    function recordStreakDay(dayStr = window.WrapUp.localDay()) {
      if (!goalsState.streak.enabled) return;
      if (goalsState.streak.days.includes(dayStr)) return;
      goalsState.streak.days = uniqueDates([...goalsState.streak.days, dayStr]);
      const stats = computeStreakStats(goalsState.streak.days);
      goalsState.streak.longest = stats.longest;
      saveLocalGoalsState();
      window.WrapUp.account?.saveGoalsAndStreak(goalsState.goals, goalsState.streak);
      renderGoalsBanner();
    }

    function computeYearlyTotals(allReads, year) {
      const yearPrefix = `${year}-`;
      let books = 0;
      let pages = 0;
      let audioMinutes = 0;

      for (const read of allReads) {
        const statusKey = normalizeShelfStatus(read.readingStatus);
        const ed = read.edition;
        const finishedThisYear = isFinished(read) && readMonth(read).startsWith(yearPrefix);
        const rereadsThisYear = (read.rereadDates || []).filter((d) => d.startsWith(yearPrefix)).length;
        const completions = (finishedThisYear ? 1 : 0) + rereadsThisYear;

        if (completions > 0) {
          books += completions;
          if (ed?.format === 'audiobook' && ed.totalAudioMinutes) {
            audioMinutes += ed.totalAudioMinutes * completions;
          } else if (ed?.totalPages) {
            pages += ed.totalPages * completions;
          }
        } else if ((statusKey === 'currently_reading' || statusKey === 'dnf') && read.progressLogs?.length) {
          const latest = read.progressLogs[0];
          const logYear = window.WrapUp.localDay(latest.timestamp).slice(0, 4);
          if (logYear === String(year)) {
            if (latest.unit === 'page') pages += latest.value;
            else if (latest.unit === 'minutes') audioMinutes += latest.value;
          }
        }
      }
      return { books, pages, hours: Math.round((audioMinutes / 60) * 10) / 10 };
    }

    function renderGoalsBanner() {
      if (!goalsBannerTitle || !goalsProgressGrid) return;
      const year = new Date().getFullYear();
      const { booksTarget, pagesTarget, hoursTarget } = goalsState.goals;
      const hasTargets = booksTarget > 0 || pagesTarget > 0 || hoursTarget > 0;
      const streakOn = Boolean(goalsState.streak.enabled);
      const totals = computeYearlyTotals(reads, year);

      goalsBannerTitle.textContent = `${year} Reading Goals`;
      if (openGoalsBtn) openGoalsBtn.textContent = hasTargets || streakOn ? 'Edit Goals' : 'Set Goals';

      if (logStreakTodayBtn) {
        if (streakOn) {
          const st = computeStreakStats(goalsState.streak.days);
          logStreakTodayBtn.hidden = false;
          logStreakTodayBtn.textContent = st.loggedToday ? '✓ Logged Today' : 'Log Today';
          logStreakTodayBtn.disabled = st.loggedToday;
        } else {
          logStreakTodayBtn.hidden = true;
        }
      }

      if (!hasTargets && !streakOn) {
        goalsProgressGrid.hidden = true;
        if (goalsBannerHint) goalsBannerHint.hidden = false;
        return;
      }

      if (goalsBannerHint) goalsBannerHint.hidden = true;
      goalsProgressGrid.hidden = false;

      const items = [];
      const addMeter = (label, current, target, suffix = '') => {
        const pct = Math.min(100, Math.round((current / target) * 100));
        const meter = document.createElement('div');
        meter.className = 'goal-meter';
        meter.innerHTML = `
          <div class="goal-meter-head">
            <span>${label}</span>
            <strong>${current.toLocaleString()}${suffix} / ${target.toLocaleString()}${suffix}</strong>
          </div>
          <div class="goal-bar"><div class="goal-bar-fill" style="width:${pct}%"></div></div>
        `;
        items.push(meter);
      };

      if (booksTarget > 0) addMeter('Books', totals.books, booksTarget);
      if (pagesTarget > 0) addMeter('Pages', totals.pages, pagesTarget);
      if (hoursTarget > 0) addMeter('Listening', totals.hours, hoursTarget, 'h');

      if (streakOn) {
        const st = computeStreakStats(goalsState.streak.days);
        const pill = document.createElement('div');
        pill.className = 'streak-pill';
        pill.textContent = `🔥 ${st.current}-day streak` + (st.longest > st.current ? ` · Best ${st.longest}` : '');
        items.push(pill);
      }

      goalsProgressGrid.replaceChildren(...items);
    }
    const exportButton = document.getElementById('exportLibraryBtn');
    const importButton = document.getElementById('importLibraryBtn');
    const importInput = document.getElementById('importLibraryInput');
    const search = document.getElementById('librarySearch');
    const status = document.getElementById('libraryStatus');
    const resultsStatus = document.getElementById('libraryResultsStatus');
    const tools = document.getElementById('libraryTools');
    const filters = document.getElementById('libraryFilters');
    const libraryNav = [...document.querySelectorAll('[data-library-view]:not([hidden])')];
    const libraryScreen = document.getElementById('tab-library');
    const sorts = document.getElementById('librarySort');
    const shelves = [...libraryScreen.querySelectorAll('[data-shelf-status]')];
    const layouts = [...libraryScreen.querySelectorAll('[data-library-layout]')];
    const resetFilters = document.getElementById('resetLibraryFilters');
    const seriesFilter = document.getElementById('clearSeriesFilter');
    const bookControls = [search, readStatus, monthPicker, starsFilter, spiceFilter];
    let selectedSeries = '';

    function clearBookFilters() {
      for (const control of bookControls) control.value = '';
      selectedSeries = '';
    }

    function browseSeries(series) {
      clearBookFilters();
      selectedSeries = series;
      showLibraryView('books');
      render();
      seriesFilter.focus();
    }
    const missingList = document.getElementById('missingCoverList');
    const missingStatus = document.getElementById('missingCoverStatus');
    const brokenCovers = new Map();
    async function saveCover(read, image, isbn) {
      let savedRecord = null;
      await transact('readwrite', (store) => {
        const lookup = store.get(read.id);
        lookup.onsuccess = () => {
          const current = lookup.result;
          if (!current || current.image !== read.image) return;
          savedRecord = { ...current, image, isbn, coverConfirmed: true, updatedAt: Date.now() };
          store.put(savedRecord);
        };
      });
      if (savedRecord) {
        brokenCovers.delete(read.id);
        window.WrapUp.account?.syncRead(savedRecord);
      }
      return Boolean(savedRecord);
    }

    const openCoverFinder = window.WrapUp.bindCoverFinder({
      saveCover: async (read, image, isbn) => {
        if (!await saveCover(read, image, isbn)) throw new Error('Read changed');
      },
      onSaved: async (read) => {
        await refreshShelf();
        status.textContent = `Cover saved for “${read.title}”.`;
      },
    });

    function needsCover(read) {
      return !read.image || brokenCovers.get(read.id) === read.image
        || (!read.coverConfirmed && /^https:\/\/covers\.openlibrary\.org\/b\/isbn\//i.test(read.image));
    }

    function renderMissingCovers() {
      const pending = reads.filter(needsCover);
      missingStatus.textContent = pending.length
        ? `${pending.length} ${pending.length === 1 ? 'book needs' : 'books need'} a cover or an edition check.`
        : 'No missing covers. Books without a cover will appear here.';
      missingList.replaceChildren(...pending.map((read) => {
        const row = document.createElement('article');
        const text = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = read.title;
        const meta = document.createElement('p');
        meta.className = 'muted-hint';
        const isbn = window.WrapUp.isbnForRead(read);
        meta.textContent = [read.author, isbn && 'ISBN ' + isbn].filter(Boolean).join(' · ');
        text.append(title);
        if (meta.textContent) text.append(meta);
        const find = document.createElement('button');
        find.type = 'button';
        find.className = 'btn btn-secondary btn-sm';
        find.textContent = 'Find Cover';
        find.setAttribute('aria-label', `Find cover for ${read.title}`);
        find.addEventListener('click', () => openCoverFinder(read));
        row.append(text, find);
        return row;
      }));
    }

    function showLibraryView(view) {
      for (const button of libraryNav) {
        const active = button.dataset.libraryView === view;
        button.setAttribute('aria-pressed', String(active));
        document.getElementById(button.getAttribute('aria-controls')).hidden = !active;
      }
      libraryScreen.scrollTop = 0;
      if (view === 'missing') renderMissingCovers();
      filters.open = false;
    }

    for (const button of libraryNav) {
      button.addEventListener('click', () => showLibraryView(button.dataset.libraryView));
    }
    document.addEventListener('click', (event) => {
      if (tools.open && (!tools.contains(event.target) || event.target.closest('.library-tools-menu button'))) tools.open = false;
    });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (tools.open && tools.contains(document.activeElement)) {
        tools.open = false;
        tools.querySelector('summary').focus();
      }
      if (filters.open && filters.contains(document.activeElement)) {
        filters.open = false;
        filters.querySelector('summary').focus();
      }
    });
    const grid = document.getElementById('libraryGrid');
    let reads = [];

    function syncReadStatus() {
      const val = detailsForm.elements.readingStatus.value;
      const dnf = val === 'dnf';
      const dnfGroup = document.getElementById('dnfFieldsGroup');
      if (dnfGroup) dnfGroup.hidden = !dnf;
      const upNextLabel = document.getElementById('upNextRankLabel');
      if (upNextLabel) upNextLabel.hidden = val !== 'to_read';
      detailsForm.elements.upNextRank.disabled = val !== 'to_read';
      detailsForm.elements.dnfStopValue.disabled = !dnf;
      detailsForm.elements.finishedOn.closest('label').hidden = !dnf && val !== 'read';
      detailsForm.elements.startedOn.closest('label').hidden = val === 'to_read';
      document.getElementById('readDateLabel').textContent = dnf ? 'Date stopped' : 'Date finished';
    }

    function renderRereads(read) {
      const dates = read?.rereadDates || [];
      document.getElementById('rereadHeading').textContent = dates.length
        ? `Reread History (${dates.length})` : 'Reread History';
      rereadList.replaceChildren(...dates.map((date) => {
        const row = document.createElement('li');
        const time = document.createElement('time');
        time.dateTime = date;
        time.textContent = dateLabel.format(new Date(date));
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn btn-ghost btn-sm';
        remove.textContent = 'Remove';
        remove.setAttribute('aria-label', `Remove reread from ${time.textContent}`);
        remove.addEventListener('click', () => changeReread(date, false));
        row.append(time, remove);
        return row;
      }));
    }

    async function changeReread(date, add) {
      if (!editingRead || savingReread) return;
      const id = editingRead.id;
      savingReread = true;
      let updated;
      let message = 'This book is no longer in your library.';
      try {
        await transact('readwrite', (store) => {
          const request = store.get(id);
          request.onsuccess = () => {
            const current = request.result;
            if (!current) return;
            const dates = current.rereadDates || [];
            if (add && dates.includes(date)) {
              message = 'A reread is already logged for that date.';
              return;
            }
            const rereadDates = add ? uniqueDates([...dates, date]) : dates.filter((day) => day !== date);
            updated = { ...current, rereadDates, updatedAt: Date.now() };
            store.put(updated);
            message = add ? 'Reread logged.' : 'Reread removed.';
          };
        });
        if (detailsDialog.open && editingRead?.id === id) {
          if (updated) {
            editingRead = updated;
            renderRereads(updated);
          }
          rereadStatus.textContent = message;
        }
        if (updated) {
          window.WrapUp.account?.syncRead(updated);
          await refreshShelf();
        }
      } catch {
        if (detailsDialog.open && editingRead?.id === id) rereadStatus.textContent = 'Could not save reread history.';
      } finally {
        savingReread = false;
      }
    }

    rereadForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const date = rereadOn.value;
      if (validDate(date) && date <= window.WrapUp.localDay()) changeReread(date, true);
    });

    function syncEditionFormatFields() {
      const fmt = detailsForm.elements.editionFormat?.value || '';
      const isAudio = fmt === 'audiobook';
      const pagesLabel = document.getElementById('editionPagesLabel');
      const audioLabel = document.getElementById('editionAudioLabel');
      if (pagesLabel) pagesLabel.hidden = isAudio;
      if (audioLabel) audioLabel.hidden = !isAudio;
    }

    function formatEditionSummary(read) {
      const parts = [];
      const ed = read.edition;
      if (ed?.format) {
        const label = ed.format === 'audiobook' ? 'Audiobook' : ed.format === 'digital' ? 'Digital' : 'Print';
        parts.push(label);
        if (ed.format === 'audiobook' && ed.totalAudioMinutes) {
          const hrs = Math.floor(ed.totalAudioMinutes / 60);
          const mins = ed.totalAudioMinutes % 60;
          parts.push(hrs ? `${hrs}h ${mins}m` : `${mins}m`);
        } else if (ed.totalPages) {
          parts.push(`${ed.totalPages} pp`);
        }
      }
      if (read.pacing) {
        parts.push(read.pacing.charAt(0).toUpperCase() + read.pacing.slice(1));
      }
      return parts.join(' · ');
    }

    function renderContentWarnings() {
      if (cwSummary) {
        cwSummary.textContent = pendingContentWarnings.length
          ? `Content Warnings (${pendingContentWarnings.length})`
          : 'Content Warnings';
      }
      if (!cwList) return;
      cwList.replaceChildren(...pendingContentWarnings.map((cw, idx) => {
        const li = document.createElement('li');
        li.className = 'cw-item';
        const main = document.createElement('div');
        main.className = 'cw-item-main';
        const label = document.createElement('span');
        label.className = 'cw-label';
        label.textContent = cw.label;
        const sev = document.createElement('span');
        sev.className = `cw-severity ${cw.severity}`;
        sev.textContent = cw.severity;
        main.append(label, sev);

        const actions = document.createElement('div');
        actions.className = 'cw-item-actions';
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-ghost btn-sm';
        delBtn.textContent = '×';
        delBtn.setAttribute('aria-label', `Remove ${cw.label}`);
        delBtn.addEventListener('click', () => {
          pendingContentWarnings.splice(idx, 1);
          renderContentWarnings();
        });
        actions.append(delBtn);
        li.append(main, actions);
        return li;
      }));
    }

    function addContentWarningFromInputs() {
      const label = (cwLabelInput?.value || '').trim().slice(0, 100);
      const severity = cwSeveritySelect?.value || 'moderate';
      if (!label || !validWarningSeverities.includes(severity)) return;
      const existingIdx = pendingContentWarnings.findIndex(
        (w) => w.label.toLowerCase() === label.toLowerCase() && w.severity === severity
      );
      if (existingIdx < 0) {
        pendingContentWarnings.push({
          bookId: editingRead?.id || '',
          label,
          severity,
          votes: 1,
        });
      }
      if (cwLabelInput) cwLabelInput.value = '';
      renderContentWarnings();
    }

    function normalizeBookText(value) {
      return String(value || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
    }

    async function warningKey(value) {
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
      return hex(new Uint8Array(hash));
    }

    function warningBookIdentity(read) {
      const title = normalizeBookText(read?.title);
      const author = normalizeBookText(read?.author || read?.authors?.[0]);
      if (title && author) return JSON.stringify([title, author]);
      const isbn = read?.isbn || read?.edition?.isbn;
      return isbn ? 'isbn:' + isbn : '';
    }

    function sharedWarningError(error) {
      return error?.code === 'permission-denied'
        ? 'Community warnings are unavailable. The updated Firestore rules must be published.'
        : 'Could not reach community warnings. Try again when online.';
    }

    async function loadSharedWarnings(announcement = '') {
      const request = ++warningRequest;
      const account = window.WrapUp.account;
      const uid = account?.getUser()?.uid;
      const identity = warningBookIdentity(editingRead);
      shareWarningBtn.disabled = !uid || !identity;
      sharedWarningsList.replaceChildren();
      if (!identity || !uid) {
        sharedWarningsStatus.textContent = !identity
          ? 'Save this book with a title and author or ISBN to see community warnings.'
          : 'Sign in to see community warnings.';
        return;
      }
      sharedWarningsStatus.textContent = 'Loading community warnings…';
      const isCurrent = () => request === warningRequest && detailsDialog.open && account.getUser()?.uid === uid;
      try {
        const bookKey = await warningKey(identity);
        const warnings = await account.listSharedWarnings(bookKey);
        if (!isCurrent()) return;
        const usable = warnings.filter((item) => validateContentWarning(item) && /^[a-f0-9]{64}$/.test(item.id));
        sharedWarningsStatus.textContent = announcement || (usable.length ? '' : 'No community warnings for this book yet.');
        sharedWarningsList.replaceChildren(...usable.map((item) => {
          const warning = validateContentWarning(item, editingRead.id);
          const row = document.createElement('li');
          row.className = 'cw-item';
          const label = document.createElement('span');
          label.textContent = `${warning.label} · ${warning.severity}${getMatchedAvoidWarnings({ contentWarnings: [warning] }).length
            ? ' · Matches a topic you avoid' : ''}`;
          const vote = document.createElement('button');
          vote.type = 'button';
          vote.className = 'btn btn-secondary btn-sm';
          vote.textContent = `Upvote · ${warning.votes}`;
          vote.setAttribute('aria-label', `Upvote ${warning.label} (${warning.votes})`);
          vote.addEventListener('click', async () => {
            if (!isCurrent()) return;
            vote.disabled = true;
            try {
              const voted = await account.voteForSharedWarning(bookKey, item.id);
              if (isCurrent()) await loadSharedWarnings(voted ? 'Vote saved.' : 'You already voted for this warning.');
            } catch (error) {
              if (isCurrent()) sharedWarningsStatus.textContent = sharedWarningError(error);
            } finally {
              vote.disabled = false;
            }
          });
          const keep = document.createElement('button');
          keep.type = 'button';
          keep.className = 'btn btn-ghost btn-sm';
          keep.textContent = 'Add to Book';
          keep.setAttribute('aria-label', `Add ${warning.label} to this book`);
          const alreadyAdded = () => pendingContentWarnings.some((existing) =>
            normalizeBookText(existing.label) === normalizeBookText(warning.label) && existing.severity === warning.severity);
          keep.disabled = alreadyAdded();
          keep.addEventListener('click', () => {
            if (!isCurrent()) return;
            if (!alreadyAdded()) pendingContentWarnings.push(warning);
            keep.disabled = true;
            renderContentWarnings();
            sharedWarningsStatus.textContent = 'Warning added. Choose Save Details to keep it with this book.';
          });
          const actions = document.createElement('div');
          actions.className = 'cw-item-actions';
          actions.append(vote, keep);
          row.append(label, actions);
          return row;
        }));
      } catch (error) {
        if (isCurrent()) sharedWarningsStatus.textContent = sharedWarningError(error);
      }
    }

    sharedWarnings.addEventListener('toggle', () => { if (sharedWarnings.open && detailsDialog.open) loadSharedWarnings(); });
    document.getElementById('refreshSharedWarnings').addEventListener('click', () => loadSharedWarnings());
    shareWarningBtn.addEventListener('click', async () => {
      const account = window.WrapUp.account;
      const uid = account?.getUser()?.uid;
      const read = editingRead;
      const identity = warningBookIdentity(read);
      const label = cwLabelInput.value.trim();
      const severity = cwSeveritySelect.value;
      if (!uid || !identity) return;
      if (!label || !validWarningSeverities.includes(severity)) {
        sharedWarningsStatus.textContent = 'Enter a warning label and choose its severity.';
        cwLabelInput.focus();
        return;
      }
      const isCurrent = () => detailsDialog.open && editingRead?.id === read.id && account.getUser()?.uid === uid;
      shareWarningBtn.disabled = true;
      try {
        const [bookKey, id] = await Promise.all([
          warningKey(identity), warningKey(JSON.stringify([normalizeBookText(label), severity])),
        ]);
        if (!isCurrent()) return;
        const voted = await account.voteForSharedWarning(bookKey, id, { label, severity });
        if (isCurrent()) {
          cwLabelInput.value = '';
          await loadSharedWarnings(voted ? 'Warning shared. Your vote was counted.' : 'You already voted for this warning.');
        }
      } catch (error) {
        if (isCurrent()) sharedWarningsStatus.textContent = sharedWarningError(error);
      } finally {
        if (isCurrent()) shareWarningBtn.disabled = false;
      }
    });

    function getMatchedAvoidWarnings(read) {
      if (!read?.contentWarnings?.length) return [];
      const prefs = window.WrapUp.account?.getProfile?.()?.preferences;
      if (!prefs) return [];
      const avoid = new Set([
        ...(prefs.avoidTopics || []),
        ...(prefs.avoidCustom ? prefs.avoidCustom.split(',') : []),
      ].map((s) => s.trim().toLowerCase()).filter(Boolean));
      if (!avoid.size) return [];
      return read.contentWarnings.filter((cw) => avoid.has(cw.label.toLowerCase()));
    }

    function formatProgressPoint(entry, edition) {
      if (entry.unit === 'percent') return `${entry.value}%`;
      if (entry.unit === 'minutes') {
        const hrs = Math.floor(entry.value / 60);
        const mins = entry.value % 60;
        const base = hrs ? `${hrs}h ${mins}m` : `${mins}m`;
        if (edition?.totalAudioMinutes) {
          const pct = Math.min(100, Math.round((entry.value / edition.totalAudioMinutes) * 100));
          return `${base} (${pct}%)`;
        }
        return base;
      }
      const base = `p. ${entry.value}`;
      if (edition?.totalPages) {
        const pct = Math.min(100, Math.round((entry.value / edition.totalPages) * 100));
        return `${base} (${pct}%)`;
      }
      return base;
    }

    function renderProgressLogs() {
      if (progressLogSummary) {
        progressLogSummary.textContent = pendingProgressLogs.length
          ? `Progress Log & Journal (${pendingProgressLogs.length})`
          : 'Progress Log & Journal';
      }
      if (!progressLogList) return;
      const activeEd = editingRead?.edition || {
        totalPages: Number(detailsForm.elements.totalPages?.value) || 0,
        totalAudioMinutes: Number(detailsForm.elements.totalAudioMinutes?.value) || 0,
      };
      progressLogList.replaceChildren(...pendingProgressLogs.map((entry, idx) => {
        const li = document.createElement('li');
        li.className = 'progress-log-item';
        const head = document.createElement('div');
        head.className = 'progress-log-head';
        const point = document.createElement('span');
        point.className = 'progress-log-point';
        point.textContent = formatProgressPoint(entry, activeEd);
        const right = document.createElement('div');
        right.className = 'cw-item-actions';
        const time = document.createElement('span');
        time.className = 'progress-log-time';
        time.textContent = new Date(entry.timestamp).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-ghost btn-sm';
        delBtn.textContent = '×';
        delBtn.setAttribute('aria-label', 'Remove progress entry');
        delBtn.addEventListener('click', () => {
          pendingProgressLogs.splice(idx, 1);
          renderProgressLogs();
        });
        right.append(time, delBtn);
        head.append(point, right);
        li.append(head);

        if (entry.note) {
          const note = document.createElement('p');
          note.className = 'progress-log-note';
          note.textContent = entry.note;
          li.append(note);
        }
        if (entry.quote) {
          const quote = document.createElement('blockquote');
          quote.className = 'progress-log-quote';
          quote.textContent = `“${entry.quote.replace(/^[“"]|[”"]$/g, '')}”`;
          li.append(quote);
        }
        return li;
      }));
    }

    function addProgressLogFromInputs() {
      const rawVal = progressValueInput?.value;
      if (rawVal === '' || rawVal == null) return;
      const unit = validProgressUnits.includes(progressUnitSelect?.value) ? progressUnitSelect.value : 'page';
      const value = Number(rawVal);
      const max = unit === 'percent' ? 100 : unit === 'minutes'
        ? Number(detailsForm.elements.totalAudioMinutes?.value) || 50000
        : Number(detailsForm.elements.totalPages?.value) || 20000;
      if (!inRange(value, max)) {
        progressValueInput.setCustomValidity(`Enter a whole number from 0 to ${max}.`);
        progressValueInput.reportValidity();
        return;
      }
      progressValueInput.setCustomValidity('');
      const note = (progressNoteInput?.value || '').trim().slice(0, 1000);
      const quote = (progressQuoteInput?.value || '').trim().slice(0, 1000);
      const now = Date.now();
      pendingProgressLogs.unshift({
        id: 'pl-' + now + '-' + Math.random().toString(36).slice(2, 6),
        bookId: editingRead?.id || '',
        timestamp: now,
        value,
        unit,
        ...(note ? { note } : {}),
        ...(quote ? { quote } : {}),
      });
      if (progressValueInput) progressValueInput.value = '';
      if (progressNoteInput) progressNoteInput.value = '';
      if (progressQuoteInput) progressQuoteInput.value = '';
      renderProgressLogs();
    }

    function openReadDetails(read, defaultStatus = 'read') {
      lookupRevision++;
      lookupIsbnBtn.disabled = false;
      editingRead = read;
      warningRequest++;
      sharedWarnings.open = false;
      sharedWarningsStatus.textContent = '';
      sharedWarningsList.replaceChildren();
      pendingDetailsCover = '';
      detailsForm.reset();
      if (detailsCoverInput) detailsCoverInput.value = '';
      coverReader?.abort();
      coverReader = null;
      manualCover = false;
      showCover(read?.image);
      catalogFields.clear();
      catalogGenres.clear();
      document.getElementById('seriesDetails').open = false;
      document.getElementById('notesDetails').open = false;
      clearDuplicate();
      if (detailsIsbnLookup) detailsIsbnLookup.value = read?.isbn || read?.edition?.isbn || '';
      if (detailsIsbnStatus) detailsIsbnStatus.textContent = '';
      if (detailsBookResults) {
        detailsBookResults.hidden = true;
        detailsBookResults.replaceChildren();
      }
      document.getElementById('readDetailsHeading').textContent = read
        ? 'Book Details'
        : defaultStatus === 'dnf' ? 'Log Did Not Finish' : 'Add Book';
      if (saveReadDetailsBtn) {
        saveReadDetailsBtn.textContent = read ? 'Save Details' : 'Add to Library';
      }
      for (const field of ['title', 'author', 'series', 'seriesNumber', 'seriesTotal', 'notes', 'dnfReason', 'description', 'review', 'upNextRank', 'dnfStopValue']) {
        if (detailsForm.elements[field]) detailsForm.elements[field].value = read?.[field] || '';
      }
      if (detailsForm.elements.dnfStopUnit) detailsForm.elements.dnfStopUnit.value = read?.dnfStopUnit || 'percent';
      if (detailsForm.elements.tags) detailsForm.elements.tags.value = (read?.tags || []).join(', ');
      detailsForm.elements.rating.value = String(read?.rating || 0);
      detailsForm.elements.spice.value = String(read?.spice || 0);
      const statusVal = read ? normalizeShelfStatus(read.readingStatus) : normalizeShelfStatus(defaultStatus);
      detailsForm.elements.readingStatus.value = statusVal;
      if (detailsForm.elements.startedOn) detailsForm.elements.startedOn.value = read?.startedOn || '';
      detailsForm.elements.finishedOn.value = read?.finishedOn
        || (read?.dateUnknown || statusVal === 'to_read' || statusVal === 'currently_reading'
          ? ''
          : window.WrapUp.localDay(read?.savedAt));
      detailsForm.elements.reread.checked = Boolean(read?.reread);
      if (detailsForm.elements.owned) detailsForm.elements.owned.checked = Boolean(read?.owned);

      // Edition, pacing, genres, and moods
      const ed = read?.edition || read?.editions?.[0] || null;
      if (detailsForm.elements.editionFormat) detailsForm.elements.editionFormat.value = ed?.format || '';
      if (detailsForm.elements.isbn) detailsForm.elements.isbn.value = ed?.isbn || read?.isbn || '';
      if (detailsForm.elements.totalPages) detailsForm.elements.totalPages.value = ed?.totalPages ? String(ed.totalPages) : '';
      if (detailsForm.elements.totalAudioMinutes) detailsForm.elements.totalAudioMinutes.value = ed?.totalAudioMinutes ? String(ed.totalAudioMinutes) : '';
      if (detailsForm.elements.pacing) detailsForm.elements.pacing.value = read?.pacing || '';
      for (const group of ['genres', 'moods']) {
        const selected = new Set(read?.[group] || []);
        detailsForm.querySelectorAll(`[data-book-chip-group="${group}"] [data-book-chip]`).forEach((btn) => {
          const active = selected.has(btn.dataset.bookChip);
          btn.classList.toggle('active', active);
          btn.setAttribute('aria-pressed', String(active));
        });
      }
      const metaDetails = document.getElementById('bookMetaDetails');
      if (metaDetails) metaDetails.open = false;
      const cwDetails = document.getElementById('contentWarningsDetails');
      if (cwDetails) cwDetails.open = false;
      const plDetails = document.getElementById('progressLogDetails');
      if (plDetails) plDetails.open = false;
      pendingContentWarnings = (read?.contentWarnings || []).map((cw) => ({ ...cw }));
      pendingProgressLogs = (read?.progressLogs || []).map((pl) => ({ ...pl }));
      if (cwLabelInput) cwLabelInput.value = '';
      if (progressValueInput) progressValueInput.value = '';
      progressValueInput?.setCustomValidity('');
      if (progressNoteInput) progressNoteInput.value = '';
      if (progressQuoteInput) progressQuoteInput.value = '';
      if (progressUnitSelect) progressUnitSelect.value = ed?.format === 'audiobook' ? 'minutes' : 'page';
      renderContentWarnings();
      renderProgressLogs();
      syncEditionFormatFields();

      detailsStatus.textContent = '';
      detailsRatings.textContent = [
        read?.rating && `★ ${read.rating}/5`,
        read?.spice && `🌶 ${read.spice}/5`,
      ].filter(Boolean).join(' · ');
      detailsRatings.hidden = !detailsRatings.textContent;
      rereadHistory.hidden = !read || (!isFinished(read) && !read.rereadDates?.length);
      rereadOn.max = window.WrapUp.localDay();
      rereadOn.value = rereadOn.max;
      rereadStatus.textContent = '';
      renderRereads(read);
      syncReadStatus();
      if (!detailsDialog.open) detailsDialog.showModal();
      detailsDialog.scrollTop = 0;
    }

    function render() {
      const query = normalizeBookText(search.value);
      const month = monthPicker.value;
      const filter = readStatus.value;
      const visible = reads.filter((read) => {
        const statusKey = normalizeShelfStatus(read.readingStatus);
        const hasReread = read.rereadDates?.some((date) => !month || date.startsWith(month + '-'));
        if (month && readMonth(read) !== month && !hasReread) return false;
        if (filter === 'reread' && !hasReread) return false;
        if (filter === 'finished' && !isFinished(read) && !hasReread) return false;
        if (filter === 'up_next' && (statusKey !== 'to_read' || !read.upNextRank)) return false;
        if (filter === 'owned' && !read.owned) return false;
        if (['currently_reading', 'to_read', 'dnf'].includes(filter) && statusKey !== filter) return false;
        if (selectedSeries && normalizeBookText(read.series) !== normalizeBookText(selectedSeries)) return false;
        const isbn = String(window.WrapUp.isbnForRead(read) || read.edition?.isbn || '').replace(/[-\s]/g, '').toUpperCase();
        return (starsFilter.value === '' || Number(read.rating || 0) === Number(starsFilter.value))
          && (spiceFilter.value === '' || Number(read.spice || 0) === Number(spiceFilter.value))
          && (!query || [read.title, read.author, read.series, read.review, ...(read.genres || []), ...(read.moods || []), ...(read.tags || [])]
            .some((field) => normalizeBookText(field).includes(query))
            || (/^[\dXx -]+$/.test(query) && isbn?.includes(query.replace(/[- ]/g, '').toUpperCase())));
      });

      const byTitle = (a, b) => a.title.localeCompare(b.title);
      const finishDate = (book) => isFinished(book)
        ? book.finishedOn || (book.dateUnknown ? '' : window.WrapUp.localDay(book.savedAt))
        : '';
      const comparisons = {
        recent: filter === 'up_next' ? (a, b) => a.upNextRank - b.upNextRank : null,
        finished: (a, b) => finishDate(b).localeCompare(finishDate(a)),
        title: byTitle,
        author: (a, b) => Number(!a.author) - Number(!b.author)
          || (a.author || '').localeCompare(b.author || ''),
        rating: (a, b) => (b.rating || 0) - (a.rating || 0),
        spice: (a, b) => (b.spice || 0) - (a.spice || 0),
      };
      const compare = comparisons[sorts.value];
      if (compare) visible.sort((a, b) => compare(a, b) || byTitle(a, b));
      sorts.options[0].textContent = filter === 'up_next' ? 'Up Next Order' : 'Newest Added';

      for (const button of shelves) button.setAttribute('aria-pressed', String(button.dataset.shelfStatus === filter));
      const filterCount = [readStatus, monthPicker, starsFilter, spiceFilter].filter((control) => control.value).length;
      filters.querySelector('summary').textContent = filterCount ? `Filters (${filterCount})` : 'Filters';
      resetFilters.hidden = !filterCount && !query && !selectedSeries;
      seriesFilter.hidden = !selectedSeries;
      seriesFilter.textContent = selectedSeries ? `${selectedSeries} ×` : '';
      resultsStatus.classList.toggle('library-empty-note', !visible.length);
      resultsStatus.textContent = !reads.length
        ? 'Add a book or import a reading list to start your library.'
        : visible.length
          ? `${visible.length} ${visible.length === 1 ? 'book' : 'books'}${visible.length !== reads.length ? ` of ${reads.length}` : ''}`
          : 'No matching books.';
      grid.replaceChildren(...visible.map((read) => {
        const card = document.createElement('article');
        card.className = 'library-card';
        const cover = document.createElement(read.image ? 'img' : 'span');
        if (read.image) {
          cover.src = read.image;
          cover.alt = '';
          cover.loading = 'lazy';
          cover.addEventListener('error', () => {
            const missing = document.createElement('span');
            missing.className = 'library-cover-placeholder';
            missing.setAttribute('aria-hidden', 'true');
            missing.textContent = read.title.trim().charAt(0).toUpperCase();
            cover.replaceWith(missing);
            brokenCovers.set(read.id, read.image);
            syncCoverAction();
            if (!document.getElementById('libraryMissingCovers').hidden) renderMissingCovers();
          }, { once: true });
        } else {
          cover.className = 'library-cover-placeholder';
          cover.setAttribute('aria-hidden', 'true');
          cover.textContent = read.title.trim().charAt(0).toUpperCase();
        }
        const info = document.createElement('div');
        info.className = 'library-card-info';
        const title = document.createElement('h3');
        title.textContent = read.title;
        if (read.author) {
          const author = document.createElement('p');
          author.className = 'library-card-byline';
          author.textContent = read.author;
          info.append(author);
        }
        const details = document.createElement('button');
        details.type = 'button';
        details.className = 'library-cover-button';
        details.append(cover, title);
        details.setAttribute('aria-label', `Book details for ${read.title}`);
        details.addEventListener('click', () => openReadDetails(read));

        const statusKey = normalizeShelfStatus(read.readingStatus);
        const shelf = document.createElement('p');
        shelf.className = 'library-card-shelf';
        if (statusKey === 'to_read') {
          shelf.textContent = read.upNextRank ? `Up Next #${read.upNextRank}` : 'Want to Read';
        } else if (statusKey === 'currently_reading') {
          shelf.textContent = 'Currently Reading';
        } else if (statusKey === 'dnf') {
          const stop = read.dnfStopValue
            ? (read.dnfStopUnit === 'page' ? ` at p. ${read.dnfStopValue}` : ` at ${read.dnfStopValue}%`)
            : '';
          shelf.textContent = `DNF${stop}`;
        } else {
          shelf.textContent = 'Read';
        }
        info.append(shelf);

        const badges = [];
        if (read.owned) badges.push('Owned');
        const rereads = read.rereadDates?.filter((date) => !month || date.startsWith(month + '-')).length || 0;
        if (rereads) badges.push(`${rereads} ${rereads === 1 ? 'reread' : 'rereads'}`);
        if (read.rating) badges.push(`★ ${read.rating}/5`);
        if (read.spice) badges.push(`🌶 ${read.spice}/5`);
        if (badges.length) {
          const ratings = document.createElement('p');
          ratings.textContent = badges.join(' · ');
          info.append(ratings);
        }
        if (read.reread) {
          const favorite = document.createElement('p');
          favorite.textContent = 'Would reread';
          info.append(favorite);
        }

        if (read.tags?.length) {
          const tagLine = document.createElement('p');
          tagLine.textContent = read.tags.slice(0, 4).map((t) => `#${t}`).join(' ');
          info.append(tagLine);
        }
        if (read.progressLogs?.length) {
          const latest = read.progressLogs[0];
          const progLine = document.createElement('p');
          progLine.textContent = `Progress: ${formatProgressPoint(latest, read.edition)}`;
          info.append(progLine);
        }
        const edSummary = formatEditionSummary(read);
        if (edSummary) {
          const edLine = document.createElement('p');
          edLine.textContent = edSummary;
          info.append(edLine);
        }
        const matchedCw = getMatchedAvoidWarnings(read);
        if (matchedCw.length) {
          const cwAlert = document.createElement('p');
          cwAlert.className = 'cw-card-alert';
          cwAlert.textContent = `⚠ CW: ${matchedCw.map((w) => `${w.label} (${w.severity})`).join(', ')}`;
          info.append(cwAlert);
        } else if (read.contentWarnings?.length) {
          const cwLine = document.createElement('p');
          cwLine.textContent = `${read.contentWarnings.length} content ${read.contentWarnings.length === 1 ? 'warning' : 'warnings'}`;
          info.append(cwLine);
        }

        const use = document.createElement('button');
        use.type = 'button';
        use.className = 'btn btn-secondary btn-sm';
        function syncCoverAction() {
          const missing = needsCover(read);
          use.textContent = missing ? 'Find Cover' : 'Use Cover';
          use.setAttribute('aria-label', `${missing ? 'Find' : 'Use'} cover for ${read.title}`);
        }
        syncCoverAction();
        use.addEventListener('click', () => needsCover(read) ? openCoverFinder(read) : addToWrapUp(read));
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn btn-ghost btn-sm';
        remove.textContent = 'Delete';
        remove.setAttribute('aria-label', `Delete ${read.title} from library`);
        remove.addEventListener('click', async () => {
          if (!window.confirm(`Remove “${read.title}” from your library?`)) return;
          try {
            await transact('readwrite', (store) => { store.delete(read.id); });
            window.WrapUp.account?.deleteRead(read.id);
            await refreshShelf();
          } catch {
            status.textContent = 'Could not remove this read. Try again.';
          }
        });
        const actions = document.createElement('div');
        actions.className = 'library-card-actions';
        actions.append(use);
        actions.append(remove);
        card.append(details, info, actions);
        return card;
      }));
    }

    async function refreshShelf() {
      try {
        const [savedReads, images] = await Promise.all([transact('readonly', (store) => store.getAll()), loadImages()]);
        reads = savedReads.sort((a, b) => b.savedAt - a.savedAt || a.title.localeCompare(b.title));
        const bookMonths = reads.flatMap((read) =>
          [readMonth(read), ...(read.rereadDates || []).map((date) => date.slice(0, 7))]);
        const stars = starsFilter.value;
        const ratings = [...new Set([...commonRatings, ...reads.map((read) => read.rating).filter(Boolean)])].sort((a, b) => a - b);
        starsFilter.replaceChildren(new Option('Any', ''), new Option('Unrated', '0'), ...ratings.map((rating) => new Option(String(rating), String(rating))));
        starsFilter.value = stars === '' || stars === '0' || ratings.includes(Number(stars)) ? stars : '';
        updateMonths(monthPicker, bookMonths);
        updateMonths(wrapUpMonth, images.map(imageMonth));
        render();
        renderGoalsBanner();
        renderImages(wrapUpMonth.value);
        renderSeries(reads, browseSeries);
        renderMissingCovers();
      } catch {
        status.textContent = 'Could not open your library. Check that browser storage is available.';
      }
    }

    document.querySelector('[data-tab="library"]').addEventListener('click', () => {
      status.textContent = '';
      tools.open = false;
      filters.open = false;
      refreshShelf();
    });
    function updateMonths(picker, values) {
      const selected = picker.value;
      const months = [...new Set(values.filter(Boolean))].sort().reverse();
      picker.replaceChildren(new Option('All months', ''),
        ...months.map((month) => new Option(window.WrapUp.monthLabel(month), month)));
      if (months.includes(selected)) picker.value = selected;
    }

    wrapUpMonth.addEventListener('change', () => renderImages(wrapUpMonth.value));
    search.addEventListener('input', render);
    readStatus.addEventListener('change', applyShelfFilter);
    for (const control of [starsFilter, spiceFilter, monthPicker, sorts]) control.addEventListener('change', render);
    function applyShelfFilter() {
      if (['currently_reading', 'to_read', 'up_next'].includes(readStatus.value)) monthPicker.value = '';
      render();
    }

    for (const button of shelves) {
      button.addEventListener('click', () => {
        readStatus.value = button.dataset.shelfStatus;
        applyShelfFilter();
      });
    }
    resetFilters.addEventListener('click', () => {
      clearBookFilters();
      render();
      search.focus();
    });
    seriesFilter.addEventListener('click', () => {
      selectedSeries = '';
      render();
      search.focus();
    });

    function setLayout(value) {
      grid.classList.toggle('library-book-list', value === 'list');
      for (const button of layouts) button.setAttribute('aria-pressed', String(button.dataset.libraryLayout === value));
    }

    const layoutKey = 'monthly-reads-library-layout';
    try { setLayout(localStorage.getItem(layoutKey) === 'list' ? 'list' : 'grid'); } catch { setLayout('grid'); }
    for (const button of layouts) {
      button.addEventListener('click', () => {
        const layout = button.dataset.libraryLayout;
        setLayout(layout);
        try { localStorage.setItem(layoutKey, layout); } catch { /* Layout still applies for this session. */ }
      });
    }
    document.getElementById('addBookBtn').addEventListener('click', () => openReadDetails(null, 'read'));
    document.getElementById('addDnfBtn').addEventListener('click', () => openReadDetails(null, 'dnf'));
    const duplicateBox = document.getElementById('bookDuplicate');
    let duplicateRead;
    function clearDuplicate() {
      duplicateRead = null;
      duplicateBox.hidden = true;
      if (!editingRead) saveReadDetailsBtn.textContent = 'Add to Library';
    }

    function findDuplicate(fields) {
      const title = normalizeBookText(fields.title);
      const author = normalizeBookText(fields.author);
      const isbnMatch = fields.isbn && reads.find((read) =>
        (read.isbn || read.edition?.isbn || '').replace(/[-\s]/g, '').toUpperCase() === fields.isbn);
      return isbnMatch || reads.find((read) => title === normalizeBookText(read.title)
        && author === normalizeBookText(read.author || read.authors?.join(', ')));
    }

    duplicateBox.querySelector('button').addEventListener('click', () => openReadDetails(duplicateRead));
    detailsForm.addEventListener('input', (event) => {
      if (['title', 'author', 'isbn'].includes(event.target.name)) clearDuplicate();
      detailsStatus.textContent = '';
    });

    const coverPreview = document.getElementById('detailsCoverPreview');
    let coverReader;
    let manualCover = false;
    function showCover(src) {
      coverPreview.hidden = !src;
      if (src) coverPreview.src = src;
      else coverPreview.removeAttribute('src');
      detailsCoverName.textContent = src ? 'Change' : '+ Cover';
      detailsCoverBtn.setAttribute('aria-label', src ? 'Change book cover' : 'Upload book cover');
    }

    coverPreview.addEventListener('error', () => {
      if (!coverPreview.hasAttribute('src')) return;
      pendingDetailsCover = '';
      manualCover = false;
      showCover('');
      detailsStatus.textContent = 'Cover unavailable. Upload a cover or save without one.';
    });
    detailsCoverBtn.addEventListener('click', () => detailsCoverInput.click());
    detailsCoverInput.addEventListener('change', () => {
      const file = detailsCoverInput.files[0];
      detailsCoverInput.value = '';
      if (!file || !file.type.startsWith('image/')) return;
      coverReader?.abort();
      const reader = coverReader = new FileReader();
      reader.onload = () => {
        if (!detailsDialog.open || reader !== coverReader) return;
        pendingDetailsCover = String(reader.result || '');
        manualCover = true;
        showCover(pendingDetailsCover);
      };
      reader.onerror = () => { detailsStatus.textContent = 'Could not read this cover. Try another image.'; };
      reader.readAsDataURL(file);
    });

    // Undo only values supplied by the previous result, preserving unrelated reader edits.
    const catalogFields = new Map();
    const catalogGenres = new Set();
    function applyBookMetadataToForm(book) {
      clearDuplicate();
      detailsStatus.textContent = '';
      for (const [input, { before, filled }] of catalogFields) {
        if (input.value === filled) input.value = before;
      }
      catalogFields.clear();
      const values = {
        title: book.title, author: book.author, description: book.description,
        isbn: book.isbn, totalPages: book.totalPages,
        editionFormat: book.format || (book.totalPages ? 'print' : ''),
      };
      for (const [name, value] of Object.entries(values)) {
        const input = detailsForm.elements[name];
        if (!value || (name === 'editionFormat' && input.value)) continue;
        const before = input.value;
        input.value = value;
        catalogFields.set(input, { before, filled: input.value });
      }
      syncEditionFormatFields();
      for (const chip of catalogGenres) {
        chip.classList.remove('active');
        chip.setAttribute('aria-pressed', 'false');
      }
      catalogGenres.clear();
      detailsForm.querySelectorAll('[data-book-chip-group="genres"] [data-book-chip]').forEach((chip) => {
        if (book.genres?.includes(chip.dataset.bookChip) && !chip.classList.contains('active')) {
          catalogGenres.add(chip);
          chip.classList.add('active');
          chip.setAttribute('aria-pressed', 'true');
        }
      });
      if (!manualCover) {
        pendingDetailsCover = book.cover || book.thumb || '';
        showCover(pendingDetailsCover || editingRead?.image);
      }
      detailsBookResults.hidden = true;
      detailsBookResults.replaceChildren();
      detailsIsbnStatus.textContent = 'Details filled in. Review before saving.';
    }

    document.getElementById('detailsScanBtn').addEventListener('click', () => {
      window.WrapUp.scanISBN((isbn) => {
        detailsIsbnLookup.value = isbn;
        runDetailsIsbnLookup();
      });
    });
    detailsIsbnLookup.addEventListener('input', () => {
      lookupRevision++;
      lookupIsbnBtn.disabled = false;
      detailsBookResults.hidden = true;
      detailsBookResults.replaceChildren();
      detailsIsbnStatus.textContent = '';
    });

    async function runDetailsIsbnLookup() {
      const raw = (detailsIsbnLookup?.value || '').trim();
      if (!raw) {
        if (detailsIsbnStatus) detailsIsbnStatus.textContent = 'Enter a title, author, or ISBN to search.';
        return;
      }
      const revision = ++lookupRevision;
      const isCurrent = () => detailsDialog.open && revision === lookupRevision;
      if (lookupIsbnBtn) lookupIsbnBtn.disabled = true;
      if (detailsIsbnStatus) detailsIsbnStatus.textContent = 'Searching books…';
      if (detailsBookResults) {
        detailsBookResults.hidden = true;
        detailsBookResults.replaceChildren();
      }
      try {
        const results = await window.WrapUp.searchBookCatalog(raw);
        if (!isCurrent()) return;
        if (!results.length) {
          if (detailsIsbnStatus) detailsIsbnStatus.textContent = 'No matching books found. You can enter details manually.';
          return;
        }
        if (results.length === 1) {
          applyBookMetadataToForm(results[0]);
          return;
        }
        if (detailsIsbnStatus) detailsIsbnStatus.textContent = `Found ${results.length} books — select one to auto-fill:`;
        if (detailsBookResults) {
          detailsBookResults.hidden = false;
          detailsBookResults.replaceChildren(...results.map((book) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'details-book-option';
            if (book.thumb) {
              const img = document.createElement('img');
              img.src = book.thumb;
              img.alt = '';
              img.loading = 'lazy';
              btn.append(img);
            }
            const meta = document.createElement('div');
            meta.className = 'details-book-option-meta';
            const titleEl = document.createElement('strong');
            titleEl.textContent = book.title;
            const subEl = document.createElement('span');
            subEl.textContent = [book.author, book.year, book.totalPages ? `${book.totalPages} pp` : ''].filter(Boolean).join(' · ');
            meta.append(titleEl, subEl);
            btn.append(meta);
            btn.addEventListener('click', () => applyBookMetadataToForm(book));
            return btn;
          }));
        }
      } catch {
        if (isCurrent() && detailsIsbnStatus) detailsIsbnStatus.textContent = 'Could not reach book lookup services right now.';
      } finally {
        if (isCurrent() && lookupIsbnBtn) lookupIsbnBtn.disabled = false;
      }
    }

    if (lookupIsbnBtn) lookupIsbnBtn.addEventListener('click', runDetailsIsbnLookup);
    if (detailsIsbnLookup) {
      detailsIsbnLookup.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          runDetailsIsbnLookup();
        }
      });
    }

    if (addProgressLogBtn) {
      addProgressLogBtn.addEventListener('click', () => {
        addProgressLogFromInputs();
        recordStreakDay();
      });
    }
    for (const control of [progressValueInput, progressUnitSelect, detailsForm.elements.totalPages, detailsForm.elements.totalAudioMinutes]) {
      control?.addEventListener('input', () => progressValueInput?.setCustomValidity(''));
    }
    if (openGoalsBtn && goalsDialog) {
      openGoalsBtn.addEventListener('click', () => {
        const year = new Date().getFullYear();
        const yearLabel = document.getElementById('goalsYearLabel');
        if (yearLabel) yearLabel.textContent = String(year);
        document.getElementById('goalBooksInput').value = goalsState.goals.booksTarget ? String(goalsState.goals.booksTarget) : '';
        document.getElementById('goalPagesInput').value = goalsState.goals.pagesTarget ? String(goalsState.goals.pagesTarget) : '';
        document.getElementById('goalHoursInput').value = goalsState.goals.hoursTarget ? String(goalsState.goals.hoursTarget) : '';
        document.getElementById('streakEnabledToggle').checked = Boolean(goalsState.streak.enabled);
        document.getElementById('goalsFormStatus').textContent = '';
        goalsDialog.showModal();
      });
    }
    document.getElementById('closeGoalsBtn')?.addEventListener('click', () => goalsDialog?.close());
    if (logStreakTodayBtn) {
      logStreakTodayBtn.addEventListener('click', () => recordStreakDay());
    }
    if (goalsForm) {
      goalsForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const year = new Date().getFullYear();
        goalsState.goals = {
          year,
          booksTarget: Math.max(0, Math.min(999, Math.round(Number(document.getElementById('goalBooksInput').value) || 0))),
          pagesTarget: Math.max(0, Math.min(500000, Math.round(Number(document.getElementById('goalPagesInput').value) || 0))),
          hoursTarget: Math.max(0, Math.min(10000, Math.round(Number(document.getElementById('goalHoursInput').value) || 0))),
        };
        goalsState.streak.enabled = Boolean(document.getElementById('streakEnabledToggle').checked);
        saveLocalGoalsState();
        window.WrapUp.account?.saveGoalsAndStreak(goalsState.goals, goalsState.streak);
        renderGoalsBanner();
        goalsDialog?.close();
      });
    }
    if (addCwBtn) addCwBtn.addEventListener('click', addContentWarningFromInputs);
    if (cwLabelInput) {
      cwLabelInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          addContentWarningFromInputs();
        }
      });
    }
    detailsForm.elements.readingStatus.addEventListener('change', syncReadStatus);
    detailsForm.elements.editionFormat?.addEventListener('change', syncEditionFormatFields);
    detailsForm.querySelectorAll('[data-book-chip-group] [data-book-chip]').forEach((chip) => {
      chip.addEventListener('click', () => {
        catalogGenres.delete(chip);
        const active = !chip.classList.contains('active');
        chip.classList.toggle('active', active);
        chip.setAttribute('aria-pressed', String(active));
      });
    });
    document.getElementById('closeReadDetailsBtn').addEventListener('click', () => detailsDialog.close());
    detailsForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (savingDetails) return;
      const readId = editingRead?.id;
      const form = new FormData(detailsForm);
      const title = String(form.get('title')).trim();
      if (!title) {
        detailsStatus.textContent = 'Enter a title.';
        return;
      }
      const rating = Math.max(0, Math.min(5, Math.round((Number(form.get('rating')) || 0) * 4) / 4));
      const spice = Math.max(0, Math.min(5, Math.round(Number(form.get('spice')) || 0)));
      const readingStatus = normalizeShelfStatus(String(form.get('readingStatus') || 'read'));
      const fields = {
        title,
        rating,
        spice,
        reread: form.has('reread'),
        owned: form.has('owned'),
        readingStatus,
      };
      const uid = window.WrapUp.account?.getUser?.()?.uid;
      if (uid && !editingRead?.userId) fields.userId = uid;
      fields.dnfReason = String(form.get('dnfReason') || '').trim();
      for (const key of ['author', 'startedOn', 'finishedOn', 'series', 'notes', 'description', 'review']) {
        fields[key] = String(form.get(key) || '').trim();
      }
      if (readingStatus === 'to_read') fields.startedOn = '';
      if (['to_read', 'currently_reading'].includes(readingStatus)) fields.finishedOn = '';
      if (fields.startedOn && fields.finishedOn && fields.startedOn > fields.finishedOn) {
        detailsStatus.textContent = 'The end date must be on or after the start date.';
        return;
      }
      const authors = fields.author ? fields.author.split(',').map((a) => a.trim()).filter(Boolean) : [];
      if (authors.length) fields.authors = authors;
      fields.tags = [...new Set(
        String(form.get('tags') || '').split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean)
      )].slice(0, 30);
      fields.dateUnknown = !fields.finishedOn;
      for (const key of ['seriesNumber', 'seriesTotal', 'upNextRank']) {
        fields[key] = Math.max(0, Math.min(999, Math.round(Number(form.get(key)) || 0)));
      }
      if (readingStatus === 'dnf') {
        fields.dnfStopUnit = form.get('dnfStopUnit') === 'page' ? 'page' : 'percent';
        fields.dnfStopValue = Math.max(0, Math.min(fields.dnfStopUnit === 'page' ? 20000 : 100,
          Math.round(Number(form.get('dnfStopValue')) || 0)));
      } else {
        fields.dnfStopValue = 0;
      }
      if (fields.seriesTotal && fields.seriesNumber > fields.seriesTotal) {
        document.getElementById('seriesDetails').open = true;
        detailsStatus.textContent = 'Book number is higher than the series total.';
        return;
      }
      const pacing = String(form.get('pacing') || '').trim();
      fields.pacing = validPacings.includes(pacing) ? pacing : '';
      fields.genres = Array.from(detailsForm.querySelectorAll('[data-book-chip-group="genres"] [data-book-chip].active'))
        .map((btn) => btn.dataset.bookChip);
      fields.moods = Array.from(detailsForm.querySelectorAll('[data-book-chip-group="moods"] [data-book-chip].active'))
        .map((btn) => btn.dataset.bookChip);

      const cleanIsbn = String(form.get('isbn') || '').replace(/[-\s]/g, '').toUpperCase();
      if (/^(?:\d{13}|\d{9}[\dX])$/.test(cleanIsbn)) fields.isbn = cleanIsbn;

      if (!readId) {
        const match = findDuplicate(fields);
        if (match && duplicateRead?.id !== match.id) {
          duplicateRead = match;
          duplicateBox.hidden = false;
          duplicateBox.querySelector('span').textContent = 'This book is already in your library.';
          saveReadDetailsBtn.textContent = 'Add anyway';
          return;
        }
      }
      if (coverReader?.readyState === FileReader.LOADING) {
        detailsStatus.textContent = 'Cover still loading. Try saving again in a moment.';
        return;
      }
      if (pendingDetailsCover) {
        fields.image = pendingDetailsCover;
        fields.coverConfirmed = true;
      }

      const fmt = String(form.get('editionFormat') || '').trim();
      if (validEditionFormats.includes(fmt)) {
        const totalPages = Math.max(0, Math.min(20000, Math.round(Number(form.get('totalPages')) || 0)));
        const totalAudioMinutes = Math.max(0, Math.min(50000, Math.round(Number(form.get('totalAudioMinutes')) || 0)));
        const editionId = fields.isbn ? `${fmt}-${fields.isbn}` : fmt;
        const activeEdition = {
          id: editionId,
          format: fmt,
          ...(fields.isbn ? { isbn: fields.isbn } : {}),
          ...((fields.image || editingRead?.image) ? { coverImage: fields.image || editingRead.image } : {}),
          ...(fmt !== 'audiobook' && totalPages ? { totalPages } : {}),
          ...(fmt === 'audiobook' && totalAudioMinutes ? { totalAudioMinutes } : {}),
        };
        fields.editionId = editionId;
        fields.edition = activeEdition;
        const existingEditions = (editingRead?.editions || []).filter((edition) => {
          const id = edition.id || (edition.isbn ? `${edition.format}-${edition.isbn}` : edition.format);
          return id !== editionId;
        });
        fields.editions = [activeEdition, ...existingEditions].slice(0, 10);
      }
      savingDetails = true;
      if (saveReadDetailsBtn) saveReadDetailsBtn.disabled = true;
      try {
        let savedRecord = null;
        await transact('readwrite', (store) => {
          const now = Date.now();
          if (!readId) {
            const newId = hex(crypto.getRandomValues(new Uint8Array(32)));
            const contentWarnings = pendingContentWarnings.map((cw) => ({ ...cw, bookId: newId }));
            const progressLogs = pendingProgressLogs.map((pl) => ({ ...pl, bookId: newId }));
            savedRecord = {
              id: newId,
              image: '',
              rating: 0,
              spice: 0,
              savedAt: now,
              updatedAt: now,
              ...fields,
              ...(contentWarnings.length ? { contentWarnings } : {}),
              ...(progressLogs.length ? { progressLogs } : {}),
            };
            store.add(savedRecord);
            return;
          }
          const request = store.get(readId);
          request.onsuccess = () => {
            if (request.result) {
              const contentWarnings = pendingContentWarnings.map((cw) => ({ ...cw, bookId: readId }));
              const progressLogs = pendingProgressLogs.map((pl) => ({ ...pl, bookId: readId }));
              savedRecord = {
                ...request.result,
                ...fields,
                contentWarnings,
                progressLogs,
                updatedAt: now,
              };
              store.put(savedRecord);
            }
          };
        });
        if (savedRecord) window.WrapUp.account?.syncRead(savedRecord);
        detailsDialog.close();
        if (!readId) {
          clearBookFilters();
          showLibraryView('books');
          status.textContent = `Added “${title}” to your library.` + (savedRecord?.image ? '' : ' Tap Find Cover on its card to add cover art.');
        }
        await refreshShelf();
      } catch {
        detailsStatus.textContent = 'Could not save book details.';
      } finally {
        savingDetails = false;
        if (saveReadDetailsBtn) saveReadDetailsBtn.disabled = false;
      }
    });
    importButton.addEventListener('click', () => importInput.click());
    importInput.addEventListener('change', async () => {
      const file = importInput.files[0];
      importInput.value = '';
      if (!file) return;
      importButton.disabled = true;
      try {
        let backup;
        try {
          backup = parseBackup(await file.text());
        } catch {
          status.textContent = 'Choose a valid Monthly Reads backup. Nothing was imported.';
          return;
        }
        const { added, skipped, rereadsAdded, progressAdded } = await mergeBackup(backup);
        if (added || rereadsAdded) {
          const allReads = await transact('readonly', (store) => store.getAll());
          window.WrapUp.account?.syncReads(allReads);
        }
        search.value = '';
        monthPicker.value = '';
        await Promise.all([refreshShelf(), onTemplatesChanged()]);
        status.textContent = added + (added === 1 ? ' item imported. ' : ' items imported. ')
          + skipped + (skipped === 1 ? ' duplicate skipped.' : ' duplicates skipped.')
          + (rereadsAdded ? ` ${rereadsAdded} ${rereadsAdded === 1 ? 'reread' : 'rereads'} restored.` : '')
          + (progressAdded ? ` ${progressAdded} progress ${progressAdded === 1 ? 'entry' : 'entries'} restored.` : '');
      } catch {
        status.textContent = 'Could not import your library. Check that browser storage is available.';
      } finally {
        importButton.disabled = false;
      }
    });

    function downloadBackup(backup, filename) {
      const file = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    }

    const csvButton = document.getElementById('importReadingHistoryBtn');
    const csvInput = document.getElementById('readingHistoryInput');
    async function fillImportedCovers(imported, summary) {
      let next = 0;
      let checked = 0;
      let saved = 0;
      const showProgress = () => {
        status.textContent = `${summary} Checking covers (${checked} of ${imported.length})…`;
      };
      async function checkCovers() {
        while (next < imported.length) {
          const read = imported[next++];
          try {
            const image = await window.WrapUp.findImportedCover(read);
            if (image && await saveCover(read, image, read.isbn)) saved++;
          } catch {
            // Keep the imported book available in Missing Covers.
          }
          checked++;
          showProgress();
        }
      }
      showProgress();
      const workers = Math.min(3, imported.length);
      await Promise.all(Array.from({ length: workers }, checkCovers));
      return saved;
    }

    csvButton.addEventListener('click', () => csvInput.click());
    csvInput.addEventListener('change', async () => {
      const file = csvInput.files[0];
      csvInput.value = '';
      if (!file) return;
      const uid = window.WrapUp.account?.getUser()?.uid;
      csvButton.disabled = true;
      try {
        let history;
        try {
          history = window.WrapUp.parseReadingHistory(await file.text());
        } catch {
          status.textContent = 'Choose a valid Goodreads or StoryGraph CSV export. Nothing was imported.';
          return;
        }

        const normalize = (value) => (value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
        let duplicates = 0;
        const imported = [];
        await transact('readwrite', (store) => {
          const request = store.getAll();
          request.onsuccess = () => {
            const titles = new Map();
            for (const book of request.result) {
              const title = normalize(book.title);
              if (!titles.has(title)) titles.set(title, new Set());
              titles.get(title).add(normalize(book.author));
            }
            for (const book of history.books) {
              const title = normalize(book.title);
              const author = normalize(book.author);
              const authors = titles.get(title) || new Set();
              if (authors.has(author) || authors.has('') || (!author && authors.size)) {
                duplicates++;
                continue;
              }
              const read = { id: hex(crypto.getRandomValues(new Uint8Array(32))), ...book, ...(uid ? { userId: uid } : {}) };
              store.add(read);
              authors.add(author);
              titles.set(title, authors);
              imported.push(read);
            }
          };
        });
        clearBookFilters();
        showLibraryView('books');
        await refreshShelf();
        const summary = history.provider + ': ' + imported.length + (imported.length === 1 ? ' read imported' : ' reads imported')
          + ' · ' + duplicates + (duplicates === 1 ? ' duplicate' : ' duplicates')
          + ' · ' + history.skipped + (history.skipped === 1 ? ' other row skipped.' : ' other rows skipped.');
        status.textContent = summary;
        if (imported.length) {
          window.WrapUp.account?.syncReads(imported);
          const covers = await fillImportedCovers(imported, summary);
          if (covers) await refreshShelf();
          status.textContent = `${summary} Covers added for ${covers} of ${imported.length}.`;
        }
      } catch {
        status.textContent = 'Could not save the imported reading history. Check that browser storage is available.';
      } finally {
        csvButton.disabled = false;
      }
    });

    exportButton.addEventListener('click', async () => {
      exportButton.disabled = true;
      try {
        const saved = await transact('readonly', (store) => store.getAll());
        if (!saved.length) {
          status.textContent = 'Save a read to your library before exporting.';
          return;
        }
        const exportedAt = new Date().toISOString();
        saved.sort((a, b) => b.savedAt - a.savedAt || a.title.localeCompare(b.title));
        downloadBackup({ format: 'monthly-reads-library', version: 1, exportedAt, reads: saved },
          'monthly-reads-library-' + exportedAt.slice(0, 10) + '.json');
        status.textContent = 'Reads exported. The file includes private book notes.';
      } catch {
        status.textContent = 'Could not export your reads. Try again.';
      } finally {
        exportButton.disabled = false;
      }
    });

    const backupButton = document.getElementById('backupAppBtn');
    backupButton.addEventListener('click', async () => {
      backupButton.disabled = true;
      try {
        const contents = await readFullBackup();
        const exportedAt = new Date().toISOString();
        const backup = { format: 'monthly-reads-app', version: 2, exportedAt, ...contents };
        downloadBackup(backup, 'monthly-reads-backup-' + exportedAt.slice(0, 10) + '.json');
        status.textContent = 'Backup downloaded. It includes private book notes.';
      } catch {
        status.textContent = 'Could not back up your app. Try again.';
      } finally {
        backupButton.disabled = false;
      }
    });

    async function mergeCloudReads(cloudReads, uid, isCurrent) {
      const validCloud = [];
      for (const raw of cloudReads || []) {
        try {
          if (!raw.userId || raw.userId === uid) validCloud.push({ ...validateRead(raw), userId: uid });
        } catch {
          // Skip malformed cloud entries without disrupting valid books.
        }
      }

      let importedCount = 0;
      let updatedCount = 0;
      const toUpload = [];

      await transact('readwrite', (store) => {
        const request = store.getAll();
        request.onsuccess = () => {
          if (!isCurrent()) return;
          const localMap = new Map(request.result.map((entry) => [entry.id, entry]));
          const cloudIds = new Set();

          for (const remote of validCloud) {
            cloudIds.add(remote.id);
            const local = localMap.get(remote.id);
            if (local?.userId && local.userId !== uid) continue;
            if (!local) {
              store.put(remote);
              importedCount++;
              continue;
            }
            const localTime = local.updatedAt || local.savedAt || 0;
            const remoteTime = remote.updatedAt || remote.savedAt || 0;
            if (remoteTime > localTime) {
              const merged = {
                ...remote,
                image: remote.image || local.image,
              };
              store.put(merged);
              updatedCount++;
            } else if (localTime > remoteTime) {
              toUpload.push({ ...local, userId: uid });
            }
            if (!local.userId && remoteTime <= localTime) store.put({ ...local, userId: uid });
          }

          for (const local of request.result) {
            if (!cloudIds.has(local.id) && (!local.userId || local.userId === uid)) {
              const owned = { ...local, userId: uid };
              if (!local.userId) store.put(owned);
              toUpload.push(owned);
            }
          }
        };
      });

      if (importedCount || updatedCount) {
        await refreshShelf();
      }
      return { toUpload, importedCount, updatedCount };
    }

    window.addEventListener('monthly-reads-account-changed', () => {
      const uid = window.WrapUp.account?.getUser()?.uid || null;
      if (uid !== goalsUid) {
        goalsUid = uid;
        goalsState = loadLocalGoalsState(uid);
        renderGoalsBanner();
      }
      if (reads.length) render();
    });
    window.addEventListener('monthly-reads-profile-changed', (ev) => {
      const docData = ev.detail;
      if (docData?.goals || docData?.streak) {
        goalsState = {
          goals: { ...goalsState.goals, ...(docData.goals || {}) },
          streak: {
            enabled: Boolean(docData.streak?.enabled ?? goalsState.streak.enabled),
            days: uniqueDates([...(goalsState.streak.days || []), ...(docData.streak?.days || [])]),
            longest: Math.max(goalsState.streak.longest || 0, docData.streak?.longest || 0),
          },
        };
        saveLocalGoalsState();
        renderGoalsBanner();
      }
      if (reads.length) render();
    });

    window.WrapUp.account?.bind({ mergeCloudReads, refreshShelf });
    if (libraryNav.some((button) => button.dataset.libraryView === 'community')) {
      window.WrapUp.bindCommunity?.();
    }

    return async function saveDownloadedWrapUp({ dataUrl, items, ...details }) {
      const uid = window.WrapUp.account?.getUser()?.uid;
      const [records, image] = await Promise.all([
        Promise.all(items.map(makeRecord)),
        fetch(dataUrl).then((response) => response.blob()),
      ]);
      const savedReads = [];
      await transact('readwrite', (transaction) => {
        const readStore = transaction.objectStore('reads');
        const now = Date.now();
        for (const record of records) {
          const request = readStore.get(record.id);
          request.onsuccess = () => {
            const previous = request.result;
            const merged = {
              ...previous,
              ...record,
              ...(previous?.userId || uid ? { userId: previous?.userId || uid } : {}),
              title: previous?.title || record.title,
              author: previous?.author || record.author,
              image: previous?.coverConfirmed ? previous.image : record.image,
              ...(previous?.edition ? {
                edition: previous.edition, editionId: previous.editionId, editions: previous.editions,
              } : {}),
              finishedOn: previous?.finishedOn || (previous?.dateUnknown || (previous && !isFinished(previous))
                ? '' : window.WrapUp.localDay(previous?.savedAt ?? record.savedAt)),
              updatedAt: now,
            };
            readStore.put(merged);
            savedReads.push(merged);
          };
        }
        transaction.objectStore('wrapUpImages').add({ ...details, image, savedAt: now, backupId: crypto.randomUUID() });
      }, ['reads', 'wrapUpImages']);

      if (savedReads.length) window.WrapUp.account?.syncReads(savedReads);

      if (document.getElementById('tab-library').classList.contains('active')) {
        await refreshShelf();
      }
    };
  }

  window.WrapUp.savedTemplates = {
    list: async () => (await transact('readonly', (store) => store.getAll(), templateStore)).reverse(),
    add: (entry) => transact('readwrite', (store) => store.add(entry), templateStore),
    remove: (id) => transact('readwrite', (store) => store.delete(id), templateStore),
  };
  window.WrapUp.bindLibrary = bindLibrary;
  window.WrapUp.openDraftStorage = openDraftStorage;
})();
