(function () {
  window.WrapUp = window.WrapUp || {};

  const STORAGE_DRAFT_KEY = 'monthly_reads_draft_v2';

  const DEFAULT_STATE = {
    cols: 3,
    rows: 3,
    coverShape: 'book',
    cornerRadius: 0,
    showRatings: false,
    showSpice: false,
    customTemplate: null, // { image, name, width, height, slots: [{x,y,w,h}], drawBehind, detectLabel }
    items: [], // Array of { image, title, rating, spice }
  };

  let state = structuredClone(DEFAULT_STATE);
  let draftStorage;
  let draftId = '';
  let draftName = '';
  let draftMonth = '';
  let lastDraftSave = 0;
  let draftSaveFailed = false;
  let selectedSlot = 0;
  let swapSourceSlot = null;
  let adjustSlotsMode = false;
  let activeMediaType = 'books';
  let searchRequest = 0;
  let lastEditorTab = 'covers';
  let dragSourceSlot = null;
  let lastLayout = null;
  let saveDownloadedWrapUp;
  const imageCache = new Map();

  const canvas = document.getElementById('previewCanvas');
  const canvasWrapper = document.getElementById('canvasWrapper');
  const emptyState = document.getElementById('emptyTemplateState');
  const slotInspector = document.getElementById('slotInspector');
  const stageHint = document.getElementById('stageHint');
  const slotOverlay = document.getElementById('slotOverlay');
  const toastEl = document.getElementById('toast');
  const editorSheet = document.getElementById('editorSheet');
  const drawerBackdrop = document.getElementById('drawerBackdrop');
  const drawerTitle = document.getElementById('drawerTitle');
  const canvasModeBanner = document.getElementById('canvasModeBanner');
  const canvasModeText = document.getElementById('canvasModeText');

  function updateDrawerTitle(tab) {
    if (!drawerTitle) return;
    if (tab === 'template') drawerTitle.textContent = 'Template & Slots';
    else if (tab === 'drafts') drawerTitle.textContent = 'Drafts';
    else {
      const item = state.items[selectedSlot];
      drawerTitle.textContent = item && item.title
        ? `Slot ${selectedSlot + 1} · ${item.title}`
        : `Slot ${selectedSlot + 1} · Add Cover`;
    }
  }

  function openDrawer(tab = 'covers') {
    if (!editorSheet) return;
    if (tab === 'library') {
      closeDrawer();
      activateWorkspaceTab('library');
      return;
    }
    activateWorkspaceTab(tab);
    updateDrawerTitle(tab);
    editorSheet.hidden = false;
    if (drawerBackdrop) drawerBackdrop.hidden = false;
  }

  function closeDrawer() {
    if (editorSheet) editorSheet.hidden = true;
    if (drawerBackdrop) drawerBackdrop.hidden = true;
  }

  function syncCanvasModeBanner() {
    if (!canvasModeBanner || !canvasModeText) return;
    if (swapSourceSlot !== null) {
      canvasModeText.textContent = `Tap any other slot to swap with Slot ${swapSourceSlot + 1}`;
      canvasModeBanner.hidden = false;
    } else if (adjustSlotsMode && state.customTemplate) {
      canvasModeText.textContent = 'Adjusting slots — drag to move or resize';
      canvasModeBanner.hidden = false;
    } else {
      canvasModeBanner.hidden = true;
    }
  }

  function showToast(msg, duration = 2600) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastEl._timer);
    toastEl._timer = setTimeout(() => toastEl.classList.remove('show'), duration);
  }

  function loadLegacyDraft() {
    try {
      const raw = localStorage.getItem(STORAGE_DRAFT_KEY);
      if (!raw) return null;
      const draft = JSON.parse(raw);
      if (!draft) return null;
      return draft.state ? draft : { state: draft, savedAt: 0 };
    } catch {
      return null;
    }
  }

  async function saveDraft() {
    const draft = { state, selectedSlot, id: draftId, name: draftName, month: draftMonth, savedAt: Math.max(Date.now(), lastDraftSave + 1) };
    lastDraftSave = draft.savedAt;
    try {
      if (draftStorage) {
        await draftStorage.save(draft);
        draftSaveFailed = false;
        return true;
      }
    } catch {
      // Fall back to local storage if IndexedDB is unavailable.
    }

    if (draft.savedAt !== lastDraftSave) return;
    try {
      localStorage.setItem(STORAGE_DRAFT_KEY, JSON.stringify(draft));
      draftSaveFailed = false;
      return false;
    } catch {
      if (!draftSaveFailed) showToast('Could not save your draft. Check browser storage before closing.', 5000);
      draftSaveFailed = true;
    }
  }

  function ensureImageLoaded(url) {
    if (!url) return Promise.resolve();
    if (imageCache.has(url)) return Promise.resolve();
    return window.WrapUp.loadImage(url)
      .then(({ img }) => {
        imageCache.set(url, img);
      })
      .catch(() => {});
  }

  function getTotalSlots() {
    if (state.customTemplate && Array.isArray(state.customTemplate.slots)) {
      return state.customTemplate.slots.length;
    }
    return 0;
  }

  async function preloadAllImages() {
    const urls = (state.items || []).map((it) => it && it.image).filter(Boolean);
    if (state.customTemplate && state.customTemplate.image) {
      urls.push(state.customTemplate.image);
    }
    await Promise.all(urls.map(ensureImageLoaded));
  }

  function syncOverlayBounds() {
    slotOverlay.style.left = `${canvas.offsetLeft}px`;
    slotOverlay.style.top = `${canvas.offsetTop}px`;
    slotOverlay.style.width = `${canvas.clientWidth}px`;
    slotOverlay.style.height = `${canvas.clientHeight}px`;
  }

  function render(persist = true) {
    const hasTemplate = Boolean(state.customTemplate && state.customTemplate.image);
    emptyState.hidden = hasTemplate;
    canvasWrapper.hidden = !hasTemplate;
    slotInspector.hidden = !hasTemplate;
    if (stageHint) stageHint.hidden = !hasTemplate;

    if (hasTemplate) {
      lastLayout = window.WrapUp.renderWrapUp(canvas, state, imageCache, {
        showPlaceholders: true,
        selectedIndex: selectedSlot,
        adjustMode: adjustSlotsMode,
      });
      syncOverlaySlots();
      updateSlotInspector();
    } else {
      lastLayout = null;
      slotOverlay.innerHTML = '';
    }

    updateCustomTemplateUI();
    syncCanvasModeBanner();
    updateDrawerTitle(lastEditorTab);
    if (persist) saveDraft();
  }

  function syncOverlaySlots() {
    if (!lastLayout) return;
    syncOverlayBounds();
    slotOverlay.innerHTML = '';
    const { W, H, slots } = lastLayout;

    slots.forEach((slot) => {
      const item = state.items[slot.index];
      const div = document.createElement('div');
      div.className =
        'slot-hit' +
        (slot.index === selectedSlot ? ' selected' : '') +
        (item && item.image ? ' filled' : '') +
        (adjustSlotsMode ? ' adjust-mode' : '');
      div.style.left = `${(slot.x / W) * 100}%`;
      div.style.top = `${(slot.y / H) * 100}%`;
      div.style.width = `${(slot.w / W) * 100}%`;
      div.style.height = `${(slot.h / H) * 100}%`;
      div.dataset.index = String(slot.index);
      div.draggable = !adjustSlotsMode && Boolean(item && item.image);
      div.title = adjustSlotsMode
        ? `Slot ${slot.index + 1} — Drag to move, drag corner to resize`
        : item && item.title
        ? `${item.title} (Drag to reorder)`
        : `Slot ${slot.index + 1} — Click to select or drop image`;

      if (adjustSlotsMode) {
        div.addEventListener('pointerdown', (e) => {
          if (e.target.classList.contains('slot-resize-handle')) return;
          e.preventDefault();
          e.stopPropagation();
          selectedSlot = slot.index;
          const rect = slotOverlay.getBoundingClientRect();
          const startX = e.clientX;
          const startY = e.clientY;
          const tplSlot = state.customTemplate.slots[slot.index];
          const origX = tplSlot.x;
          const origY = tplSlot.y;

          const onMove = (ev) => {
            const dx = (ev.clientX - startX) / rect.width;
            const dy = (ev.clientY - startY) / rect.height;
            tplSlot.x = Math.max(0, Math.min(1 - tplSlot.w, origX + dx));
            tplSlot.y = Math.max(0, Math.min(1 - tplSlot.h, origY + dy));
            render(false);
          };
          const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            saveDraft();
          };
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
          window.addEventListener('pointercancel', onUp);
          render();
        });

        const handle = document.createElement('div');
        handle.className = 'slot-resize-handle';
        handle.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          selectedSlot = slot.index;
          const rect = slotOverlay.getBoundingClientRect();
          const startX = e.clientX;
          const startY = e.clientY;
          const tplSlot = state.customTemplate.slots[slot.index];
          const origW = tplSlot.w;
          const origH = tplSlot.h;
          const lockAspect = document.getElementById('lockAspectToggle')?.checked;
          const tplAspect = (state.customTemplate.width || 9) / (state.customTemplate.height || 16);
          const targetRatio = state.coverShape === 'square' ? 1 : 2 / 3;

          const onMove = (ev) => {
            const dx = (ev.clientX - startX) / rect.width;
            const dy = (ev.clientY - startY) / rect.height;
            let newW = Math.max(0.06, Math.min(1 - tplSlot.x, origW + dx));
            let newH;
            if (lockAspect) {
              newH = (newW * tplAspect) / targetRatio;
              if (tplSlot.y + newH > 1) {
                newH = 1 - tplSlot.y;
                newW = (newH * targetRatio) / tplAspect;
              }
            } else {
              newH = Math.max(0.06, Math.min(1 - tplSlot.y, origH + dy));
            }
            tplSlot.w = Math.max(0.06, newW);
            tplSlot.h = Math.max(0.06, newH);
            render(false);
          };
          const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            saveDraft();
          };
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
          window.addEventListener('pointercancel', onUp);
        });
        div.appendChild(handle);
        slotOverlay.appendChild(div);
        return;
      }

      div.addEventListener('click', (e) => {
        e.stopPropagation();
        if (swapSourceSlot !== null) {
          if (swapSourceSlot !== slot.index) {
            const temp = state.items[slot.index] || null;
            state.items[slot.index] = state.items[swapSourceSlot] || null;
            state.items[swapSourceSlot] = temp;
            showToast(`Swapped Slot ${swapSourceSlot + 1} & Slot ${slot.index + 1}`);
          }
          swapSourceSlot = null;
          selectedSlot = slot.index;
          render();
          return;
        }
        selectedSlot = slot.index;
        render();
        openDrawer('covers');
      });

      div.addEventListener('dragstart', (e) => {
        dragSourceSlot = slot.index;
        e.dataTransfer.effectAllowed = 'move';
        div.classList.add('dragging');
      });
      div.addEventListener('dragend', () => {
        dragSourceSlot = null;
        div.classList.remove('dragging');
      });
      div.addEventListener('dragover', (e) => {
        e.preventDefault();
        div.classList.add('drag-over');
      });
      div.addEventListener('dragleave', () => div.classList.remove('drag-over'));
      div.addEventListener('drop', (e) => {
        e.preventDefault();
        div.classList.remove('drag-over');
        if (dragSourceSlot !== null && dragSourceSlot !== slot.index) {
          const temp = state.items[slot.index] || null;
          state.items[slot.index] = state.items[dragSourceSlot] || null;
          state.items[dragSourceSlot] = temp;
          selectedSlot = slot.index;
          dragSourceSlot = null;
          render();
          showToast('Swapped cover positions');
          return;
        }
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          handleUploadedFiles(e.dataTransfer.files, slot.index);
        }
      });

      slotOverlay.appendChild(div);
    });
  }

  function updateSlotInspector() {
    const slotLabel = document.getElementById('slotInspectorTitle');
    const clearSlotBtn = document.getElementById('clearSlotBtn');
    const swapSlotBtn = document.getElementById('swapSlotBtn');
    const ratingSelect = document.getElementById('slotRatingSelect');
    const totalSlots = getTotalSlots();
    if (selectedSlot >= totalSlots) selectedSlot = Math.max(0, totalSlots - 1);

    const item = state.items[selectedSlot];
    if (swapSourceSlot !== null) {
      slotLabel.textContent = `Tap a slot to swap with #${swapSourceSlot + 1}`;
    } else if (adjustSlotsMode) {
      slotLabel.textContent = `Adjusting Slot ${selectedSlot + 1} (drag to move/resize)`;
    } else {
      slotLabel.textContent = item && item.title
        ? `Slot ${selectedSlot + 1}: ${item.title}`
        : `Slot ${selectedSlot + 1} of ${totalSlots}`;
    }
    clearSlotBtn.disabled = !(item && item.image);
    if (swapSlotBtn) {
      swapSlotBtn.classList.toggle('swap-active', swapSourceSlot !== null);
      swapSlotBtn.textContent = swapSourceSlot !== null ? 'Cancel' : 'Swap';
    }
    const rating = String(item?.rating || 0);
    if (![...ratingSelect.options].some((option) => option.value === rating)) {
      ratingSelect.add(new Option(rating + ' ★', rating));
    }
    ratingSelect.value = rating;
    document.getElementById('slotSpiceSelect').value = String(item?.spice || 0);
  }

  function updateCustomTemplateUI() {
    const controls = document.getElementById('customTemplateControls');
    const removeBtn = document.getElementById('removeTemplateBtn');
    const statusEl = document.getElementById('templateDetectStatus');
    const adjustBtn = document.getElementById('adjustSlotsBtn');
    const drawBehindToggle = document.getElementById('drawBehindToggle');
    if (!controls) return;

    const tpl = state.customTemplate;
    controls.hidden = !tpl;
    if (removeBtn) removeBtn.hidden = !tpl;

    if (tpl) {
      statusEl.textContent = `${tpl.name || 'Template'}: ${tpl.detectLabel || `${tpl.slots.length} slots`}`;
      if (adjustBtn) {
        adjustBtn.classList.toggle('swap-active', adjustSlotsMode);
        adjustBtn.textContent = adjustSlotsMode ? 'Done Adjusting' : 'Adjust Slots';
      }
      if (drawBehindToggle) drawBehindToggle.checked = Boolean(tpl.drawBehind);

      const curSlot = tpl.slots[selectedSlot];
      const wSlider = document.getElementById('slotWidthSlider');
      const hSlider = document.getElementById('slotHeightSlider');
      const wVal = document.getElementById('slotWidthVal');
      const hVal = document.getElementById('slotHeightVal');
      if (curSlot && wSlider && hSlider) {
        const wp = Math.round(curSlot.w * 1000) / 10;
        const hp = Math.round(curSlot.h * 1000) / 10;
        wSlider.value = String(wp);
        hSlider.value = String(hp);
        if (wVal) wVal.textContent = `${Math.round(wp)}%`;
        if (hVal) hVal.textContent = `${Math.round(hp)}%`;
      }
    } else {
      statusEl.textContent = 'Upload any blank template (PNG/JPG) — cover slots will be auto-detected.';
    }
  }

  function findNextSlot(startIndex) {
    const total = getTotalSlots();
    if (!total) return 0;
    if (!state.items[startIndex] || !state.items[startIndex].image) return startIndex;
    for (let i = 0; i < total; i++) {
      if (!state.items[i] || !state.items[i].image) return i;
    }
    return startIndex;
  }

  async function setSlotItem(index, imageUrl, title = '', savedRead = null) {
    const total = getTotalSlots();
    if (!total) {
      showToast('Upload a template image first!');
      return;
    }
    if (index < 0 || index >= total) return;
    const targetState = state;
    const template = state.customTemplate;
    await ensureImageLoaded(imageUrl);
    if (state !== targetState || state.customTemplate !== template || index >= getTotalSlots()) return;
    if (!imageCache.has(imageUrl)) {
      showToast('Could not load this cover. Try uploading it as an image.');
      return;
    }
    const prev = state.items[index] || {};
    state.items[index] = {
      image: imageUrl,
      title: title || prev.title || `Cover ${index + 1}`,
      rating: savedRead?.rating ?? prev.rating ?? 0,
      spice: savedRead?.spice ?? prev.spice ?? 0,
      author: savedRead?.author || '',
      libraryReadId: savedRead?.id,
      ...(savedRead?.authors?.length ? { authors: savedRead.authors } : {}),
      ...(savedRead?.isbn ? { isbn: savedRead.isbn } : {}),
      ...(savedRead?.description ? { description: savedRead.description } : {}),
      ...(savedRead?.totalPages ? { totalPages: savedRead.totalPages } : {}),
      ...(savedRead?.genres?.length ? { genres: savedRead.genres } : {}),
      ...(savedRead?.format ? { format: savedRead.format } : {}),
    };
    selectedSlot = findNextSlot(Math.min(index + 1, total - 1));
    render();
    return true;
  }

  function handleUploadedFiles(fileList, startIndex = selectedSlot) {
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (!files.length) {
      showToast('Please select image files (PNG, JPG, WebP).');
      return;
    }
    const total = getTotalSlots();
    if (!total) {
      handleCustomTemplateFile(files[0]);
      return;
    }
    const targetState = state;
    const template = state.customTemplate;
    let cursor = startIndex;
    files.forEach((file) => {
      if (cursor >= total) return;
      const targetIdx = cursor++;
      const reader = new FileReader();
      reader.onload = async (ev) => {
        const dataUrl = ev.target.result;
        await ensureImageLoaded(dataUrl);
        if (state !== targetState || state.customTemplate !== template || targetIdx >= getTotalSlots()) return;
        state.items[targetIdx] = {
          image: dataUrl,
          title: file.name.replace(/\.[^/.]+$/, ''),
          rating: state.items[targetIdx]?.rating || 0,
          spice: state.items[targetIdx]?.spice || 0,
        };
        selectedSlot = findNextSlot(Math.min(targetIdx + 1, total - 1));
        render();
      };
      reader.readAsDataURL(file);
    });
    showToast(`Added ${Math.min(files.length, total - startIndex)} cover(s)`);
  }

  async function loadReadingListTemplate() {
    const targetState = state;
    const button = document.getElementById('readingListBtn');
    button.disabled = true;
    try {
      const response = await fetch(button.dataset.templateSrc);
      if (!response.ok) throw new Error('Built-in artwork unavailable');
      const artwork = await response.blob();
      // Keep drafts and backups self-contained, even if the bundled artwork changes.
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(artwork);
      });
      const template = window.WrapUp.createReadingListTemplate(dataUrl);
      await ensureImageLoaded(template.image);
      if (state !== targetState) return;
      if (!imageCache.has(template.image)) {
        showToast('Could not load the built-in template.');
        return;
      }
      state.customTemplate = template;
      state.cols = 3;
      state.rows = 3;
      state.coverShape = 'book';
      state.cornerRadius = 0;
      selectedSlot = 0;
      swapSourceSlot = null;
      adjustSlotsMode = false;
      syncFormControls();
      render();
    } catch {
      if (state === targetState) showToast('Could not load the built-in template.');
    } finally {
      button.disabled = false;
    }
  }

  function handleCustomTemplateFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('Please select an image file (PNG or JPG).');
      return;
    }
    const targetState = state;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const dataUrl = ev.target.result;
      await ensureImageLoaded(dataUrl);
      if (state !== targetState) return;
      const img = imageCache.get(dataUrl);
      if (!img) {
        showToast('Could not load template image.');
        return;
      }
      const detected = window.WrapUp.detectTemplateSlots(img, {
        cols: state.cols,
        rows: state.rows,
        coverShape: state.coverShape,
      });
      state.customTemplate = {
        image: dataUrl,
        name: file.name,
        width: img.naturalWidth,
        height: img.naturalHeight,
        slots: detected.slots,
        drawBehind: detected.drawBehind,
        detectLabel: detected.label,
      };
      if (detected.mode === 'boxes' || detected.mode === 'outlined') {
        state.cornerRadius = 0;
        syncFormControls();
      }
      selectedSlot = 0;
      adjustSlotsMode = detected.mode === 'grid';
      render();
      showToast(detected.label, 3500);
    };
    reader.readAsDataURL(file);
  }

  function prepareFinishedImage(visibility) {
    const canvas = document.createElement('canvas');
    window.WrapUp.renderWrapUp(canvas, { ...state, ...visibility }, imageCache, {
      forExport: true,
      showPlaceholders: false,
      selectedIndex: -1,
      adjustMode: false,
    });
    const title = draftName || state.customTemplate.name || 'Monthly wrap-up';
    const base = title.replace(/\.[^/.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return {
      dataUrl: canvas.toDataURL('image/png'),
      items: state.items.slice(0, getTotalSlots()).filter((item) => item?.image),
      title,
      month: draftMonth,
      filename: `${base || 'monthly-reads'}-filled.png`,
      width: canvas.width,
      height: canvas.height,
    };
  }

  function archiveFinishedImage({ file, ...snapshot }, action) {
    saveDownloadedWrapUp(snapshot).then(
      () => showToast(`${action} and saved to Library.`),
      () => showToast(`${action}. Could not save a copy to Library.`, 5000)
    );
  }

  function downloadFinishedImage(snapshot) {
    const link = document.createElement('a');
    link.download = snapshot.filename;
    link.href = snapshot.dataUrl;
    link.click();
    archiveFinishedImage(snapshot, 'Downloaded');
  }

  function syncFormControls() {
    document.getElementById('colsInput').value = state.cols;
    document.getElementById('rowsInput').value = state.rows;
    document.getElementById('radiusInput').value = state.cornerRadius;
    document.getElementById('radiusVal').textContent = `${state.cornerRadius}px`;
    document.getElementById('showRatingsToggle').checked = Boolean(state.showRatings);
    document.getElementById('showSpiceToggle').checked = Boolean(state.showSpice);

    document.querySelectorAll('[data-grid]').forEach((el) => {
      el.classList.toggle('active', el.dataset.grid === `${state.cols}x${state.rows}`);
    });
    document.querySelectorAll('[data-shape]').forEach((el) => {
      el.classList.toggle('active', el.dataset.shape === state.coverShape);
    });
  }

  async function renderSavedTemplatesList() {
    const listEl = document.getElementById('savedTemplatesList');
    let templates;
    try {
      templates = await window.WrapUp.savedTemplates.list();
    } catch {
      listEl.textContent = 'Could not open saved templates. Check that browser storage is available.';
      return;
    }
    if (!templates.length) {
      listEl.innerHTML = '<p class="muted-hint">No saved templates yet.</p>';
      return;
    }
    listEl.innerHTML = '';
    templates.forEach((tpl) => {
      const row = document.createElement('div');
      row.className = 'saved-tpl-row';
      row.innerHTML = `
        <button type="button" class="saved-tpl-load"></button>
        <button type="button" class="saved-tpl-del" title="Delete">&times;</button>
      `;
      row.querySelector('.saved-tpl-load').textContent = tpl.name;
      row.querySelector('.saved-tpl-load').addEventListener('click', async () => {
        state.customTemplate = structuredClone(tpl.customTemplate);
        state.cornerRadius = tpl.cornerRadius != null ? tpl.cornerRadius : 0;
        await preloadAllImages();
        syncFormControls();
        render();
        showToast(`Loaded "${tpl.name}"`);
      });
      row.querySelector('.saved-tpl-del').addEventListener('click', async () => {
        try {
          await window.WrapUp.savedTemplates.remove(tpl.id);
          await renderSavedTemplatesList();
        } catch {
          showToast('Could not delete the saved template.');
        }
      });
      listEl.appendChild(row);
    });
  }

  async function runSearch() {
    const input = document.getElementById('searchInput');
    const status = document.getElementById('searchStatus');
    const grid = document.getElementById('searchResults');
    const query = input.value.trim();
    if (!query) return;

    const request = ++searchRequest;
    const searchState = state;
    const media = activeMediaType;
    const isCurrent = () => request === searchRequest && state === searchState;
    status.textContent = `Searching ${media}…`;
    grid.replaceChildren();

    try {
      const results = await window.WrapUp.searchMedia(media, query);
      if (!isCurrent()) return;
      if (!results.length) {
        status.textContent = 'No covers found. Try another search or upload an image.';
        return;
      }
      status.textContent = results[0].isbn
        ? 'Exact ISBN match · ' + results[0].isbn
        : `Found ${results.length} ${results.length === 1 ? 'cover' : 'covers'}. Select one to add it to the current slot.`;

      for (const item of results) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'search-card';
        const image = document.createElement('img');
        image.src = item.thumb;
        image.alt = '';
        image.loading = 'lazy';
        const meta = document.createElement('span');
        meta.className = 'search-meta';
        const title = document.createElement('span');
        title.className = 'search-title';
        title.textContent = item.title;
        const subtitle = document.createElement('span');
        subtitle.className = 'search-sub';
        subtitle.textContent = [item.subtitle, item.year].filter(Boolean).join(' · ');
        const source = document.createElement('span');
        source.className = 'search-source';
        source.textContent = item.source;
        meta.append(title, subtitle, source);
        card.append(image, meta);

        card.addEventListener('click', async () => {
          if (!isCurrent()) return;
          card.disabled = true;
          try {
            const added = await setSlotItem(selectedSlot, item.image, item.title, media === 'books' ? {
              author: item.author || item.subtitle || '',
              authors: item.authors,
              isbn: item.isbn,
              description: item.description,
              totalPages: item.totalPages,
              genres: item.genres,
              format: item.format,
            } : { author: '' });
            if (added && isCurrent()) {
              status.textContent = `Added “${item.title}”. Next slot: ${selectedSlot + 1}.`;
              showToast(`Added “${item.title}”`);
              closeDrawer();
            }
          } finally {
            card.disabled = false;
          }
        });
        grid.appendChild(card);
      }
    } catch {
      if (isCurrent()) status.textContent = 'Search failed. Check your connection or upload a cover image.';
    }
  }

  function bindCoverUrl() {
    const form = document.getElementById('coverUrlForm');
    const input = document.getElementById('coverUrlInput');
    const title = document.getElementById('coverUrlTitle');
    const button = document.getElementById('addCoverUrlBtn');
    const status = document.getElementById('coverUrlStatus');

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      let url;
      try {
        url = new URL(input.value.trim());
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
      } catch {
        status.textContent = 'Enter a direct HTTP or HTTPS image URL.';
        return;
      }
      if (!getTotalSlots()) {
        status.textContent = 'Choose a template with a cover slot first.';
        return;
      }

      const index = selectedSlot;
      const draft = state;
      const template = state.customTemplate;
      const original = state.items[index];
      const label = title.value.trim();
      button.disabled = true;
      status.textContent = 'Checking that this image can be exported…';
      try {
        const { img } = await window.WrapUp.loadImage(url.href, { exportableOnly: true, useProxy: false });
        if (state !== draft || state.customTemplate !== template || state.items[index] !== original
          || selectedSlot !== index || index >= getTotalSlots()) {
          status.textContent = 'The target slot changed. Select the slot and try again.';
          return;
        }
        imageCache.set(url.href, img);
        if (await setSlotItem(index, url.href, label)) {
          form.reset();
          status.textContent = `Cover added to slot ${index + 1}.`;
        }
      } catch {
        status.textContent = 'This link could not be used in an export. Try uploading the image file instead.';
      } finally {
        button.disabled = false;
      }
    });
  }

  function applyCustomTemplateGrid() {
    if (!state.customTemplate) return;
    const top = parseFloat(document.getElementById('tplTopSlider').value) / 100;
    const bottom = parseFloat(document.getElementById('tplBottomSlider').value) / 100;
    const side = parseFloat(document.getElementById('tplSideSlider').value) / 100;
    const gap = parseFloat(document.getElementById('tplGapSlider').value) / 100;
    const imgAspect = (state.customTemplate.width || 9) / (state.customTemplate.height || 16);
    const bounds = {
      x: side,
      y: top,
      w: Math.max(0.2, 1 - side * 2),
      h: Math.max(0.2, 1 - top - bottom),
      imgAspect,
    };
    state.customTemplate.slots = window.WrapUp.buildGridSlots(
      bounds,
      state.cols,
      state.rows,
      state.coverShape,
      gap
    );
    state.customTemplate.detectLabel = `Fitted ${state.cols}×${state.rows} grid`;
    render();
  }

  function activateWorkspaceTab(tab) {
    const library = tab === 'library';
    document.body.classList.toggle('library-mode', library);
    document.getElementById('backToEditorBtn').hidden = !library;
    document.querySelectorAll('.tab-btn[data-tab]').forEach((button) => {
      button.classList.toggle('active', button.dataset.tab === tab);
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `tab-${tab}`);
    });

    if (library) {
      closeDrawer();
      document.getElementById('libraryHeading').focus({ preventScroll: true });
    } else {
      lastEditorTab = tab;
      updateDrawerTitle(tab);
      requestAnimationFrame(syncOverlayBounds);
    }
  }

  function returnToEditor() {
    activateWorkspaceTab(lastEditorTab);
    document.querySelector(`[data-tab="${lastEditorTab}"]`).focus();
  }

  function bindEvents() {
    window.WrapUp.bindDrafts({
      current: () => ({ id: draftId, name: draftName, month: draftMonth, hasTemplate: Boolean(state.customTemplate) }),
      list: async () => {
        if (!draftStorage) throw new Error('Draft storage unavailable');
        return draftStorage.list();
      },
      saveName: async (name, month) => {
        const previous = { id: draftId, name: draftName, month: draftMonth };
        draftId ||= crypto.randomUUID();
        draftName = name;
        draftMonth = month;
        if (!await saveDraft()) {
          ({ id: draftId, name: draftName, month: draftMonth } = previous);
          throw new Error('Draft storage unavailable');
        }
      },
      change: async (action, draft) => {
        if (!draftStorage) throw new Error('Draft storage unavailable');
        if (state.customTemplate || draftId) {
          draftId ||= crypto.randomUUID();
          draftName ||= state.customTemplate?.name || 'Untitled wrap-up';
          if (!await saveDraft()) throw new Error('Could not save the current draft');
        }
        if (action === 'open') {
          state = { ...structuredClone(DEFAULT_STATE), ...structuredClone(draft.state) };
          draftId = draft.id;
          draftName = draft.name;
        } else {
          state = action === 'duplicate'
            ? { ...structuredClone(state), items: [] }
            : structuredClone(DEFAULT_STATE);
          draftId = action === 'duplicate' ? crypto.randomUUID() : '';
          draftName = action === 'duplicate' ? `${draft.name} (copy)` : '';
        }
        draftMonth = draft.month;
        selectedSlot = action === 'open' ? draft.selectedSlot || 0 : 0;
        swapSourceSlot = null;
        dragSourceSlot = null;
        adjustSlotsMode = false;
        syncFormControls();
        render();
        await preloadAllImages();
        render(false);
      },
    });

    window.WrapUp.bindSharing({
      getSettings: () => {
        if (state.customTemplate?.image) return state;
        showToast('Choose a template before downloading.');
        return null;
      },
      prepare: prepareFinishedImage,
      save: archiveFinishedImage,
      download: downloadFinishedImage,
    });

    saveDownloadedWrapUp = window.WrapUp.bindLibrary({
      onTemplatesChanged: renderSavedTemplatesList,
      addToWrapUp: async (read) => {
        if (!getTotalSlots()) {
          returnToEditor();
          showToast('Choose a template before adding a book.');
          return;
        }
        if (await setSlotItem(selectedSlot, read.image, read.title, read)) {
          if (document.body.classList.contains('library-mode')) returnToEditor();
          showToast('Added to your wrap-up');
        }
      },
    });

    const customTemplateInput = document.getElementById('customTemplateInput');
    const triggerTemplateUpload = () => customTemplateInput.click();

    document.getElementById('uploadTemplateBtn').addEventListener('click', triggerTemplateUpload);
    document.getElementById('topUploadTemplateBtn').addEventListener('click', triggerTemplateUpload);
    document.getElementById('emptyUploadBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      triggerTemplateUpload();
    });
    document.getElementById('readingListBtn').addEventListener('click', loadReadingListTemplate);
    emptyState.addEventListener('dragover', (e) => {
      e.preventDefault();
      emptyState.classList.add('drag-over');
    });
    emptyState.addEventListener('dragleave', () => emptyState.classList.remove('drag-over'));
    emptyState.addEventListener('drop', (e) => {
      e.preventDefault();
      emptyState.classList.remove('drag-over');
      if (e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleCustomTemplateFile(e.dataTransfer.files[0]);
      }
    });

    customTemplateInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        handleCustomTemplateFile(e.target.files[0]);
      }
      customTemplateInput.value = '';
    });

    document.getElementById('removeTemplateBtn').addEventListener('click', () => {
      state.customTemplate = null;
      adjustSlotsMode = false;
      render();
      showToast('Cleared template');
    });

    // Editor and Library navigation
    document.querySelectorAll('.tab-btn[data-tab]').forEach((button) => {
      button.addEventListener('click', () => activateWorkspaceTab(button.dataset.tab));
    });
    document.getElementById('backToEditorBtn').addEventListener('click', returnToEditor);

    // Slot adjustments
    document.getElementById('adjustSlotsBtn').addEventListener('click', () => {
      adjustSlotsMode = !adjustSlotsMode;
      swapSourceSlot = null;
      if (adjustSlotsMode) closeDrawer();
      render();
    });

    document.getElementById('matchAllSizesBtn').addEventListener('click', () => {
      if (!state.customTemplate || !state.customTemplate.slots.length) return;
      const ref = state.customTemplate.slots[selectedSlot];
      if (!ref) return;
      state.customTemplate.slots.forEach((s) => {
        const cx = s.x + s.w / 2;
        const cy = s.y + s.h / 2;
        s.w = ref.w;
        s.h = ref.h;
        s.x = Math.max(0, Math.min(1 - s.w, cx - s.w / 2));
        s.y = Math.max(0, Math.min(1 - s.h, cy - s.h / 2));
      });
      render();
      showToast('Matched all slots to selected size!');
    });

    document.getElementById('redetectSlotsBtn').addEventListener('click', () => {
      if (!state.customTemplate) return;
      const img = imageCache.get(state.customTemplate.image);
      if (!img) return;
      const detected = window.WrapUp.detectTemplateSlots(img, {
        cols: state.cols,
        rows: state.rows,
        coverShape: state.coverShape,
      });
      state.customTemplate.slots = detected.slots;
      state.customTemplate.drawBehind = detected.drawBehind;
      state.customTemplate.detectLabel = detected.label;
      render();
      showToast(detected.label);
    });

    document.getElementById('addSlotBtn').addEventListener('click', () => {
      if (!state.customTemplate) return;
      const ref = state.customTemplate.slots[selectedSlot] || state.customTemplate.slots[0] || { x: 0.1, y: 0.2, w: 0.24, h: 0.2 };
      state.customTemplate.slots.push({
        x: Math.min(0.75, ref.x + 0.04),
        y: Math.min(0.75, ref.y + 0.04),
        w: ref.w,
        h: ref.h,
      });
      selectedSlot = state.customTemplate.slots.length - 1;
      adjustSlotsMode = true;
      render();
      showToast(`Added Slot ${selectedSlot + 1} — drag to position`);
    });

    document.getElementById('deleteSlotBtn').addEventListener('click', () => {
      if (!state.customTemplate || state.customTemplate.slots.length <= 1) return;
      state.customTemplate.slots.splice(selectedSlot, 1);
      state.items.splice(selectedSlot, 1);
      selectedSlot = Math.max(0, selectedSlot - 1);
      render();
      showToast('Removed slot');
    });

    document.getElementById('slotWidthSlider').addEventListener('input', (e) => {
      if (!state.customTemplate) return;
      const s = state.customTemplate.slots[selectedSlot];
      if (!s) return;
      const cx = s.x + s.w / 2;
      const cy = s.y + s.h / 2;
      const newW = Math.max(0.06, Math.min(0.95, parseFloat(e.target.value) / 100));
      s.w = newW;
      if (document.getElementById('lockAspectToggle')?.checked) {
        const tplAspect = (state.customTemplate.width || 9) / (state.customTemplate.height || 16);
        const targetRatio = state.coverShape === 'square' ? 1 : 2 / 3;
        s.h = Math.max(0.06, Math.min(0.95, (newW * tplAspect) / targetRatio));
      }
      s.x = Math.max(0, Math.min(1 - s.w, cx - s.w / 2));
      s.y = Math.max(0, Math.min(1 - s.h, cy - s.h / 2));
      render();
    });

    document.getElementById('slotHeightSlider').addEventListener('input', (e) => {
      if (!state.customTemplate) return;
      const s = state.customTemplate.slots[selectedSlot];
      if (!s) return;
      const cx = s.x + s.w / 2;
      const cy = s.y + s.h / 2;
      const newH = Math.max(0.06, Math.min(0.95, parseFloat(e.target.value) / 100));
      s.h = newH;
      if (document.getElementById('lockAspectToggle')?.checked) {
        const tplAspect = (state.customTemplate.width || 9) / (state.customTemplate.height || 16);
        const targetRatio = state.coverShape === 'square' ? 1 : 2 / 3;
        s.w = Math.max(0.06, Math.min(0.95, (newH * targetRatio) / tplAspect));
      }
      s.x = Math.max(0, Math.min(1 - s.w, cx - s.w / 2));
      s.y = Math.max(0, Math.min(1 - s.h, cy - s.h / 2));
      render();
    });

    // Grid fit controls
    document.querySelectorAll('[data-grid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [c, r] = btn.dataset.grid.split('x').map(Number);
        state.cols = c;
        state.rows = r;
        syncFormControls();
        applyCustomTemplateGrid();
      });
    });

    document.querySelectorAll('[data-shape]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.coverShape = btn.dataset.shape;
        syncFormControls();
        applyCustomTemplateGrid();
      });
    });

    document.getElementById('colsInput').addEventListener('input', (e) => {
      state.cols = Math.max(1, Math.min(6, Number(e.target.value) || 3));
      syncFormControls();
      applyCustomTemplateGrid();
    });
    document.getElementById('rowsInput').addEventListener('input', (e) => {
      state.rows = Math.max(1, Math.min(6, Number(e.target.value) || 3));
      syncFormControls();
      applyCustomTemplateGrid();
    });

    [
      ['tplTopSlider', 'tplTopVal'],
      ['tplBottomSlider', 'tplBottomVal'],
      ['tplSideSlider', 'tplSideVal'],
      ['tplGapSlider', 'tplGapVal'],
    ].forEach(([sliderId, valId]) => {
      const el = document.getElementById(sliderId);
      const valEl = document.getElementById(valId);
      el.addEventListener('input', () => {
        valEl.textContent = `${el.value}%`;
        applyCustomTemplateGrid();
      });
    });

    document.getElementById('applyGridFitBtn').addEventListener('click', () => {
      applyCustomTemplateGrid();
      showToast(`Fitted ${state.cols}×${state.rows} grid to template!`);
    });

    document.getElementById('radiusInput').addEventListener('input', (e) => {
      state.cornerRadius = Number(e.target.value);
      document.getElementById('radiusVal').textContent = `${state.cornerRadius}px`;
      render();
    });

    document.getElementById('drawBehindToggle').addEventListener('change', (e) => {
      if (!state.customTemplate) return;
      state.customTemplate.drawBehind = e.target.checked;
      render();
    });

    document.getElementById('showRatingsToggle').addEventListener('change', (e) => {
      state.showRatings = e.target.checked;
      render();
    });

    // Cover search
    const scanIsbnBtn = document.getElementById('scanIsbnBtn');
    window.WrapUp.bindIsbnScanner((isbn) => {
      document.getElementById('searchInput').value = isbn;
      runSearch();
    });
    document.querySelectorAll('[data-media]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (activeMediaType === btn.dataset.media) return;
        searchRequest++;
        activeMediaType = btn.dataset.media;
        scanIsbnBtn.hidden = activeMediaType !== 'books';
        document.getElementById('searchResults').replaceChildren();
        document.getElementById('searchStatus').textContent = activeMediaType === 'books'
          ? 'Search by title, author, or ISBN to find a cover.'
          : 'Search by title to find a cover.';
        document.querySelectorAll('[data-media]').forEach((b) => b.classList.toggle('active', b === btn));
        const input = document.getElementById('searchInput');
        if (activeMediaType === 'books') input.placeholder = 'Title, author, or ISBN';
        else if (activeMediaType === 'movies') input.placeholder = 'Search movie title...';
        else input.placeholder = 'Search album or artist...';
      });
    });

    document.getElementById('searchForm').addEventListener('submit', (e) => {
      e.preventDefault();
      runSearch();
    });

    bindCoverUrl();

    // Cover uploads
    const bulkFileInput = document.getElementById('bulkFileInput');
    const slotFileInput = document.getElementById('slotFileInput');
    const dropzone = document.getElementById('uploadDropzone');

    dropzone.addEventListener('click', () => bulkFileInput.click());
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('drag-over');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('drag-over');
      handleUploadedFiles(e.dataTransfer.files, selectedSlot);
    });
    bulkFileInput.addEventListener('change', (e) => {
      handleUploadedFiles(e.target.files, selectedSlot);
      bulkFileInput.value = '';
    });

    // Slot inspector
    document.getElementById('uploadSlotBtn').addEventListener('click', () => slotFileInput.click());
    slotFileInput.addEventListener('change', (e) => {
      handleUploadedFiles(e.target.files, selectedSlot);
      slotFileInput.value = '';
    });

    document.getElementById('slotRatingSelect').addEventListener('change', (e) => {
      const val = parseFloat(e.target.value) || 0;
      if (!state.items[selectedSlot]) state.items[selectedSlot] = { image: '', title: '', rating: 0 };
      state.items[selectedSlot].rating = val;
      if (val > 0 && !state.showRatings) {
        state.showRatings = true;
        document.getElementById('showRatingsToggle').checked = true;
      }
      render();
    });

    document.getElementById('showSpiceToggle').addEventListener('change', (e) => {
      state.showSpice = e.target.checked;
      render();
    });

    document.getElementById('slotSpiceSelect').addEventListener('change', (e) => {
      const spice = Number(e.target.value);
      state.items[selectedSlot] = { ...state.items[selectedSlot], spice };
      if (spice > 0) {
        state.showSpice = true;
        document.getElementById('showSpiceToggle').checked = true;
      }
      render();
    });

    document.getElementById('clearSlotBtn').addEventListener('click', () => {
      state.items[selectedSlot] = null;
      swapSourceSlot = null;
      render();
    });

    document.getElementById('swapSlotBtn').addEventListener('click', () => {
      if (swapSourceSlot !== null) {
        swapSourceSlot = null;
      } else {
        swapSourceSlot = selectedSlot;
        closeDrawer();
        showToast(`Tap any other slot to swap with Slot ${selectedSlot + 1}`);
      }
      updateSlotInspector();
      syncCanvasModeBanner();
    });

    // Drawer close controls & canvas mode Done button
    document.getElementById('closeDrawerBtn')?.addEventListener('click', closeDrawer);
    drawerBackdrop?.addEventListener('click', closeDrawer);
    document.getElementById('canvasModeDoneBtn')?.addEventListener('click', () => {
      swapSourceSlot = null;
      adjustSlotsMode = false;
      render();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && editorSheet && !editorSheet.hidden) {
        closeDrawer();
      }
    });

    // Hamburger menu (all screen sizes)
    const hamburgerMenuBtn = document.getElementById('hamburgerMenuBtn');
    const moreMenu = document.getElementById('moreMenu');
    if (hamburgerMenuBtn && moreMenu) {
      hamburgerMenuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = !moreMenu.hidden;
        moreMenu.hidden = isOpen;
        hamburgerMenuBtn.setAttribute('aria-expanded', String(!isOpen));
      });
      document.addEventListener('click', () => {
        if (!moreMenu.hidden) {
          moreMenu.hidden = true;
          hamburgerMenuBtn.setAttribute('aria-expanded', 'false');
        }
      });
      moreMenu.querySelectorAll('[data-menu-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
          moreMenu.hidden = true;
          hamburgerMenuBtn.setAttribute('aria-expanded', 'false');
          const action = btn.dataset.menuAction;
          if (action === 'open-library') {
            closeDrawer();
            document.querySelector('[data-tab="library"]')?.click();
          } else if (action === 'open-template') openDrawer('template');
          else if (action === 'open-drafts') openDrawer('drafts');
          else if (action === 'open-covers') openDrawer('covers');
          else if (action === 'upload-template') triggerTemplateUpload();
          else if (action === 'save-template') document.getElementById('saveTemplateBtn').click();
          else if (action === 'clear-all') document.getElementById('clearAllBtn').click();
        });
      });
    }

    // Paste image from clipboard
    window.addEventListener('paste', (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) handleUploadedFiles([file], selectedSlot);
          break;
        }
      }
    });

    // Topbar actions
    document.getElementById('clearAllBtn').addEventListener('click', () => {
      state.items = [];
      selectedSlot = 0;
      render();
      showToast('Cleared all covers');
    });

    document.getElementById('saveTemplateBtn').addEventListener('click', async () => {
      if (!state.customTemplate) {
        showToast('Upload a template image first!');
        return;
      }
      const defaultName = (state.customTemplate.name || 'My Template').replace(/\.[^/.]+$/, '');
      const name = prompt('Name your saved template:', defaultName);
      if (!name || !name.trim()) return;
      try {
        await window.WrapUp.savedTemplates.add({
          name: name.trim(),
          customTemplate: structuredClone(state.customTemplate),
          cornerRadius: state.cornerRadius,
        });
        await renderSavedTemplatesList();
        showToast(`Saved "${name.trim()}"`);
      } catch {
        showToast('Could not save the template. Check that browser storage is available.');
      }
    });


    window.addEventListener('resize', syncOverlayBounds);
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(syncOverlayBounds).observe(canvas);
    }
  }

  async function init() {
    draftMonth = window.WrapUp.localDay().slice(0, 7);
    const legacy = loadLegacyDraft();
    let stored;
    try {
      draftStorage = await window.WrapUp.openDraftStorage();
      stored = await draftStorage.load();
    } catch {
      // An existing local-storage draft can still be restored.
    }
    const draft = legacy && (!stored || legacy.savedAt > stored.savedAt) ? legacy : stored;
    if (draft) {
      state = { ...state, ...draft.state };
      selectedSlot = draft.selectedSlot || 0;
      draftId = draft.id || '';
      draftName = draft.name || '';
      draftMonth = draft.month || draftMonth;
      lastDraftSave = draft.savedAt;
      if (draft === legacy && draftStorage) saveDraft();
    }

    syncFormControls();
    renderSavedTemplatesList();
    await preloadAllImages();
    bindEvents();
    render(false);
  }

  init();
})();
