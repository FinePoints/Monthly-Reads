(function () {
  function openLibrary() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('monthly-reads-library', 2);
      request.onupgradeneeded = (event) => {
        if (event.oldVersion < 1) request.result.createObjectStore('reads', { keyPath: 'id' });
        if (event.oldVersion < 2) request.result.createObjectStore('wrapUpImages', { keyPath: 'id', autoIncrement: true });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function transact(mode, operation, storeName = 'reads') {
    const db = await openLibrary();
    try {
      return await new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, mode);
        const result = operation(transaction.objectStore(storeName));
        transaction.oncomplete = () => resolve(result?.result);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      db.close();
    }
  }

  async function makeRecord(item) {
    const bytes = new TextEncoder().encode(item.image);
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    const id = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
    return {
      id,
      image: item.image,
      title: item.title || 'Untitled read',
      rating: item.rating || 0,
      spice: item.spice || 0,
      savedAt: Date.now(),
    };
  }

  function parseBackup(text) {
    const backup = JSON.parse(text);
    if (backup?.format !== 'monthly-reads-library' || backup.version !== 1 || !Array.isArray(backup.reads)) {
      throw new Error('Unsupported library backup');
    }

    return backup.reads.map((read) => {
      if (!read || typeof read.id !== 'string' || !/^[a-f0-9]{64}$/.test(read.id)
        || typeof read.title !== 'string' || !read.title.trim()
        || typeof read.image !== 'string' || !/^(?:https?:\/\/|data:image\/[a-z0-9.+-]+[;,])/i.test(read.image)
        || !Number.isFinite(read.rating) || read.rating < 0 || read.rating > 5
        || !Number.isInteger(read.spice) || read.spice < 0 || read.spice > 5
        || !Number.isFinite(read.savedAt) || read.savedAt < 0) {
        throw new Error('Invalid library entry');
      }
      const { id, image, title, rating, spice, savedAt } = read;
      return { id, image, title, rating, spice, savedAt };
    });
  }

  function bindWrapUpImages(captureWrapUp) {
    const save = document.getElementById('saveWrapUpImageBtn');
    const status = document.getElementById('wrapUpImageStatus');
    const grid = document.getElementById('savedWrapUpImages');
    let imageUrls = [];

    async function refreshImages() {
      try {
        const saved = await transact('readonly', (store) => store.getAll(), 'wrapUpImages');
        saved.sort((a, b) => b.savedAt - a.savedAt || b.id - a.id);
        imageUrls.forEach((url) => URL.revokeObjectURL(url));
        imageUrls = [];
        status.textContent = saved.length ? 'Saved on this device.' : 'No finished images saved yet.';
        grid.replaceChildren(...saved.map((entry) => {
          const card = document.createElement('article');
          card.className = 'library-card';
          const url = URL.createObjectURL(entry.image);
          imageUrls.push(url);
          const preview = document.createElement('img');
          preview.src = url;
          preview.alt = `Finished wrap-up: ${entry.title}`;
          preview.loading = 'lazy';
          const title = document.createElement('h3');
          title.textContent = entry.title;
          const date = document.createElement('p');
          date.textContent = new Date(entry.savedAt).toLocaleDateString();
          const download = document.createElement('a');
          download.className = 'btn btn-secondary btn-sm library-download';
          download.href = url;
          download.download = `monthly-reads-wrap-up-${entry.id}.png`;
          download.textContent = 'Download PNG';
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'btn btn-ghost btn-sm';
          remove.textContent = 'Remove';
          remove.setAttribute('aria-label', `Remove saved image for ${entry.title}`);
          remove.addEventListener('click', async () => {
            if (!window.confirm('Remove this finished image from your library?')) return;
            try {
              await transact('readwrite', (store) => { store.delete(entry.id); }, 'wrapUpImages');
              await refreshImages();
            } catch {
              status.textContent = 'Could not remove this image.';
            }
          });
          card.append(preview, title, date, download, remove);
          return card;
        }));
      } catch {
        status.textContent = 'Could not open your saved images.';
      }
    }

    document.querySelector('[data-tab="library"]').addEventListener('click', refreshImages);
    save.addEventListener('click', async () => {
      save.disabled = true;
      try {
        const finished = await captureWrapUp();
        if (!finished) {
          status.textContent = 'Choose a template before saving an image.';
          return;
        }
        await transact('readwrite', (store) => {
          store.add({ ...finished, savedAt: Date.now() });
        }, 'wrapUpImages');
        await refreshImages();
        status.textContent = 'Finished PNG saved to your library.';
      } catch (error) {
        status.textContent = error.name === 'SecurityError'
          ? 'An online cover blocked image saving. Try uploading that cover as a file.'
          : 'Could not save the image. Check that browser storage is available.';
      } finally {
        save.disabled = false;
      }
    });
  }

  function bindLibrary({ getReads, addToWrapUp, captureWrapUp }) {
    bindWrapUpImages(captureWrapUp);
    const save = document.getElementById('saveReadsBtn');
    const exportButton = document.getElementById('exportLibraryBtn');
    const importButton = document.getElementById('importLibraryBtn');
    const importInput = document.getElementById('importLibraryInput');
    const search = document.getElementById('librarySearch');
    const status = document.getElementById('libraryStatus');
    const grid = document.getElementById('libraryGrid');
    let reads = [];

    function render() {
      const query = search.value.trim().toLowerCase();
      const visible = reads.filter((read) => read.title.toLowerCase().includes(query));
      status.textContent = !reads.length
        ? 'Your library is empty. Add covers to a wrap-up, then save it here.'
        : visible.length
          ? `${visible.length} ${visible.length === 1 ? 'read' : 'reads'} · Saved on this device`
          : 'No matching reads.';
      grid.replaceChildren(...visible.map((read) => {
        const card = document.createElement('article');
        card.className = 'library-card';
        const cover = document.createElement('img');
        cover.src = read.image;
        cover.alt = '';
        cover.loading = 'lazy';
        const title = document.createElement('h3');
        title.textContent = read.title;
        card.append(cover, title);

        const badges = [];
        if (read.rating) badges.push(`★ ${read.rating}/5`);
        if (read.spice) badges.push(`🌶 ${read.spice}/5`);
        if (badges.length) {
          const ratings = document.createElement('p');
          ratings.textContent = badges.join(' · ');
          card.append(ratings);
        }

        const use = document.createElement('button');
        use.type = 'button';
        use.className = 'btn btn-secondary btn-sm';
        use.textContent = 'Use Cover';
        use.setAttribute('aria-label', `Use cover for ${read.title}`);
        use.addEventListener('click', () => addToWrapUp(read));
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn btn-ghost btn-sm';
        remove.textContent = 'Remove';
        remove.setAttribute('aria-label', `Remove ${read.title} from library`);
        remove.addEventListener('click', async () => {
          if (!window.confirm(`Remove “${read.title}” from your library?`)) return;
          try {
            await transact('readwrite', (store) => { store.delete(read.id); });
            await refresh();
          } catch {
            status.textContent = 'Could not remove this read. Try again.';
          }
        });
        card.append(use, remove);
        return card;
      }));
    }

    async function refresh() {
      try {
        reads = await transact('readonly', (store) => store.getAll());
        reads.sort((a, b) => b.savedAt - a.savedAt || a.title.localeCompare(b.title));
        render();
      } catch {
        status.textContent = 'Could not open your library. Check that browser storage is available.';
      }
    }

    document.querySelector('[data-tab="library"]').addEventListener('click', refresh);
    search.addEventListener('input', render);
    importButton.addEventListener('click', () => importInput.click());
    importInput.addEventListener('change', async () => {
      const file = importInput.files[0];
      importInput.value = '';
      if (!file) return;
      importButton.disabled = true;
      try {
        let records;
        try {
          records = parseBackup(await file.text());
        } catch {
          status.textContent = 'Choose a valid Monthly Reads library export. Nothing was imported.';
          return;
        }

        let added = 0;
        const unique = new Map(records.map((read) => [read.id, read]));
        await transact('readwrite', (store) => {
          const keys = store.getAllKeys();
          keys.onsuccess = () => {
            const existing = new Set(keys.result);
            for (const [id, read] of unique) {
              if (!existing.has(id)) {
                store.add(read);
                added++;
              }
            }
          };
        });
        search.value = '';
        await refresh();
        const skipped = records.length - added;
        status.textContent = `Imported ${added} ${added === 1 ? 'read' : 'reads'}.`
          + (skipped ? ` Skipped ${skipped} ${skipped === 1 ? 'duplicate' : 'duplicates'}.` : '');
      } catch {
        status.textContent = 'Could not import your library. Check that browser storage is available.';
      } finally {
        importButton.disabled = false;
      }
    });

    exportButton.addEventListener('click', async () => {
      exportButton.disabled = true;
      try {
        const savedReads = await transact('readonly', (store) => store.getAll());
        if (!savedReads.length) {
          status.textContent = 'Save a read to your library before exporting.';
          return;
        }

        savedReads.sort((a, b) => b.savedAt - a.savedAt || a.title.localeCompare(b.title));
        const exportedAt = new Date().toISOString();
        const backup = { format: 'monthly-reads-library', version: 1, exportedAt, reads: savedReads };
        const file = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(file);
        try {
          const link = document.createElement('a');
          link.href = url;
          link.download = `monthly-reads-library-${exportedAt.slice(0, 10)}.json`;
          document.body.append(link);
          try {
            link.click();
          } finally {
            link.remove();
          }
          status.textContent = `Exported ${savedReads.length} ${savedReads.length === 1 ? 'read' : 'reads'}.`;
        } finally {
          window.setTimeout(() => URL.revokeObjectURL(url), 30000);
        }
      } catch {
        status.textContent = 'Could not export your library. Try again.';
      } finally {
        exportButton.disabled = false;
      }
    });

    save.addEventListener('click', async () => {
      const items = getReads();
      if (!items.length) {
        status.textContent = 'Add at least one cover to your wrap-up first.';
        return;
      }
      save.disabled = true;
      try {
        const records = await Promise.all(items.map(makeRecord));
        await transact('readwrite', (store) => {
          records.forEach((record) => store.put(record));
        });
        search.value = '';
        await refresh();
      } catch {
        status.textContent = 'Could not save your reads. Check that browser storage is available.';
      } finally {
        save.disabled = false;
      }
    });
  }

  window.WrapUp = window.WrapUp || {};
  window.WrapUp.bindLibrary = bindLibrary;
})();
