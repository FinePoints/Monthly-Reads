(function () {
  window.WrapUp = window.WrapUp || {};

  const STORAGE_DRAFT_KEY = 'wrapup_studio_draft_v1';
  const STORAGE_TEMPLATES_KEY = 'wrapup_studio_templates_v1';

  const DEFAULT_STATE = {
    theme: 'celestialNoir',
    aspectRatio: 'story',
    cols: 3,
    rows: 3,
    coverShape: 'book', // 'book' | 'square'
    gap: 26,
    cornerRadius: 6,
    fontPairing: '', // empty = inherit from theme
    title: 'August',
    subtitle: 'READING WRAP UP',
    credit: 'TEMPLATE BY @YOURHANDLE',
    footer: "BOOKS I'VE READ SO FAR",
    customBg: '',
    customAccent: '',
    customText: '',
    showRatings: false,
    customTemplate: null, // { image, name, width, height, slots: [{x,y,w,h}], drawBehind, showTextOverlay, detectLabel }
    items: [], // Array of { image, title, rating }
  };

  let state = loadDraft() || structuredClone(DEFAULT_STATE);
  let selectedSlot = 0;
  let swapSourceSlot = null;
  let adjustSlotsMode = false;
  let activeMediaType = 'books';
  let dragSourceSlot = null;
  let lastLayout = null;
  const imageCache = new Map(); // url -> HTMLImageElement
  let hasTaintedImage = false;

  // DOM References
  const canvas = document.getElementById('previewCanvas');
  const canvasWrapper = document.getElementById('canvasWrapper');
  const slotOverlay = document.getElementById('slotOverlay');
  const toastEl = document.getElementById('toast');

  // Generate stylish built-in sample book covers (SVG data URIs, 100% offline-safe)
  function createSampleCoverSvg(title, author, bg1, bg2, accent, textColor) {
    const safeTitle = title.replace(/&/g, '&amp;');
    const safeAuthor = author.toUpperCase().replace(/&/g, '&amp;');
    const lines = safeTitle.split('\n');
    const titleTspans = lines
      .map(
        (line, i) =>
          `<tspan x="200" dy="${i === 0 ? 0 : 54}">${line}</tspan>`
      )
      .join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${bg1}"/>
          <stop offset="100%" stop-color="${bg2}"/>
        </linearGradient>
      </defs>
      <rect width="400" height="600" fill="url(#g)"/>
      <rect x="20" y="20" width="360" height="560" fill="none" stroke="${accent}" stroke-width="2" opacity="0.55"/>
      <circle cx="200" cy="145" r="44" fill="none" stroke="${accent}" stroke-width="2.5" opacity="0.75"/>
      <polygon points="200,110 208,137 235,145 208,153 200,180 192,153 165,145 192,137" fill="${accent}" opacity="0.85"/>
      <text x="200" y="275" text-anchor="middle" font-family="Georgia, serif" font-size="44" font-weight="700" fill="${textColor}">${titleTspans}</text>
      <line x1="120" y1="450" x2="280" y2="450" stroke="${accent}" stroke-width="1.5" opacity="0.6"/>
      <text x="200" y="500" text-anchor="middle" font-family="sans-serif" font-size="22" letter-spacing="4" fill="${accent}">${safeAuthor}</text>
    </svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  const SAMPLE_BOOKS = [
    ['MIDNIGHT\nCROWN', 'Elena Vance', '#1a0918', '#4a0e2e', '#f472b6', '#fff1f5', 5],
    ['THE NEVER\nLIST', 'Jade Sterling', '#1e1b4b', '#312e81', '#fbbf24', '#f8fafc', 4.5],
    ['HAUNTING\nTHE WOODS', 'Hanna Moss', '#0c1317', '#1f2933', '#cbd5e1', '#f1f5f9', 4],
    ['SAFE\nHARBOR', 'Nora & David', '#f59e0b', '#d97706', '#fef3c7', '#1f1305', 4.5],
    ['DRIVE-IN\nSUMMER', 'Clara Rowell', '#0f766e', '#dc2626', '#fde68a', '#ffffff', 5],
    ['WINTER\nBREAKAGE', 'David Hayes', '#0284c7', '#38bdf8', '#fef08a', '#082f49', 4],
    ['PRICE OF\nADMISSION', 'Dustin Lane', '#065f46', '#10b981', '#ecfdf5', '#ffffff', 4.5],
    ['THREE OF\nHEARTS', 'Katie Reid', '#991b1b', '#ef4444', '#fee2e2', '#ffffff', 5],
    ['BACK TO\nYOU', 'Ann Liang', '#c084fc', '#f472b6', '#ffffff', '#3b0764', 4.5],
  ];

  function showToast(msg, duration = 2600) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastEl._timer);
    toastEl._timer = setTimeout(() => toastEl.classList.remove('show'), duration);
  }

  function loadDraft() {
    try {
      const raw = localStorage.getItem(STORAGE_DRAFT_KEY);
      if (!raw) return null;
      const parsed = { ...structuredClone(DEFAULT_STATE), ...JSON.parse(raw) };
      if (Array.isArray(parsed.items)) {
        parsed.items = parsed.items.map((it) =>
          it && typeof it.image === 'string' && it.image.includes('%26AMP%3B')
            ? { ...it, image: it.image.replace(/%26AMP%3B/g, '%26amp%3B') }
            : it
        );
      }
      return parsed;
    } catch {
      return null;
    }
  }

  function saveDraft() {
    try {
      localStorage.setItem(STORAGE_DRAFT_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors if huge local data URLs are uploaded
    }
  }

  function getSavedTemplates() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_TEMPLATES_KEY) || '[]');
    } catch {
      return [];
    }
  }

  function saveTemplatesList(list) {
    try {
      localStorage.setItem(STORAGE_TEMPLATES_KEY, JSON.stringify(list));
    } catch {
      showToast('Could not save template (storage full).');
    }
  }

  function ensureImageLoaded(url) {
    if (!url) return Promise.resolve();
    if (imageCache.has(url)) return Promise.resolve();
    return window.WrapUp.loadImage(url)
      .then(({ img, tainted }) => {
        if (tainted) hasTaintedImage = true;
        imageCache.set(url, img);
      })
      .catch(() => {});
  }

  function getTotalSlots() {
    if (state.customTemplate && Array.isArray(state.customTemplate.slots)) {
      return state.customTemplate.slots.length;
    }
    return state.cols * state.rows;
  }

  async function preloadAllImages() {
    const urls = (state.items || []).map((it) => it && it.image).filter(Boolean);
    if (state.customTemplate && state.customTemplate.image) {
      urls.push(state.customTemplate.image);
    }
    await Promise.all(urls.map(ensureImageLoaded));
  }

  function render() {
    lastLayout = window.WrapUp.renderWrapUp(canvas, state, imageCache, {
      showPlaceholders: true,
      selectedIndex: selectedSlot,
      adjustMode: adjustSlotsMode && Boolean(state.customTemplate),
    });
    syncOverlaySlots();
    updateSlotInspector();
    updateCustomTemplateUI();
    saveDraft();
  }

  function syncOverlayBounds() {
    slotOverlay.style.left = `${canvas.offsetLeft}px`;
    slotOverlay.style.top = `${canvas.offsetTop}px`;
    slotOverlay.style.width = `${canvas.clientWidth}px`;
    slotOverlay.style.height = `${canvas.clientHeight}px`;
  }

  function syncOverlaySlots() {
    if (!lastLayout) return;
    syncOverlayBounds();
    slotOverlay.innerHTML = '';
    const { W, H, slots } = lastLayout;

    slots.forEach((slot) => {
      const item = state.items[slot.index];
      const div = document.createElement('div');
      const isAdjust = adjustSlotsMode && Boolean(state.customTemplate);
      div.className =
        'slot-hit' +
        (slot.index === selectedSlot ? ' selected' : '') +
        (item && item.image ? ' filled' : '') +
        (isAdjust ? ' adjust-mode' : '');
      div.style.left = `${(slot.x / W) * 100}%`;
      div.style.top = `${(slot.y / H) * 100}%`;
      div.style.width = `${(slot.w / W) * 100}%`;
      div.style.height = `${(slot.h / H) * 100}%`;
      div.dataset.index = String(slot.index);
      div.draggable = !isAdjust && Boolean(item && item.image);
      div.title = isAdjust
        ? `Slot ${slot.index + 1} — Drag to move, drag corner to resize`
        : item && item.title
        ? `${item.title} (Drag to reorder)`
        : `Slot ${slot.index + 1} — Click to select or drop image`;

      if (isAdjust) {
        // Drag to move slot (with pointer capture for smooth mouse & touch)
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
            render();
          };
          const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
          };
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
          render();
        });

        // Corner handle to resize slot (respects aspect lock toggle)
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
              // Convert normalized width to normalized height preserving cover aspect ratio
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
            render();
          };
          const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
          };
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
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

      div.addEventListener('dragleave', () => {
        div.classList.remove('drag-over');
      });

      div.addEventListener('drop', (e) => {
        e.preventDefault();
        div.classList.remove('drag-over');

        // Case 1: Reordering two slots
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

        // Case 2: Dropping image files from computer onto a specific slot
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
    } else if (adjustSlotsMode && state.customTemplate) {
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
    ratingSelect.value = item && item.rating ? String(item.rating) : '0';
  }

  function updateCustomTemplateUI() {
    const controls = document.getElementById('customTemplateControls');
    const removeBtn = document.getElementById('removeTemplateBtn');
    const statusEl = document.getElementById('templateDetectStatus');
    const adjustBtn = document.getElementById('adjustSlotsBtn');
    const drawBehindToggle = document.getElementById('drawBehindToggle');
    const textOverlayToggle = document.getElementById('tplTextOverlayToggle');
    if (!controls) return;

    const tpl = state.customTemplate;
    controls.hidden = !tpl;
    if (removeBtn) removeBtn.hidden = !tpl;
    if (tpl) {
      statusEl.textContent = `${tpl.name || 'Custom template'}: ${tpl.detectLabel || `${tpl.slots.length} slots`}`;
      if (adjustBtn) {
        adjustBtn.classList.toggle('swap-active', adjustSlotsMode);
        adjustBtn.textContent = adjustSlotsMode ? 'Done Adjusting' : 'Adjust Slots';
      }
      if (drawBehindToggle) drawBehindToggle.checked = Boolean(tpl.drawBehind);
      if (textOverlayToggle) textOverlayToggle.checked = Boolean(tpl.showTextOverlay);

      // Sync selected slot width/height sliders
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
    if (!state.items[startIndex] || !state.items[startIndex].image) return startIndex;
    for (let i = 0; i < total; i++) {
      if (!state.items[i] || !state.items[i].image) return i;
    }
    return startIndex;
  }

  async function setSlotItem(index, imageUrl, title = '') {
    const total = getTotalSlots();
    if (index < 0 || index >= total) return;
    await ensureImageLoaded(imageUrl);
    const prev = state.items[index] || {};
    state.items[index] = {
      image: imageUrl,
      title: title || prev.title || `Cover ${index + 1}`,
      rating: prev.rating || 0,
    };
    // Advance selection to next empty slot for fast filling
    const nextEmpty = findNextSlot(Math.min(index + 1, total - 1));
    selectedSlot = nextEmpty;
    render();
  }

  function handleUploadedFiles(fileList, startIndex = selectedSlot) {
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (!files.length) {
      showToast('Please select image files (PNG, JPG, WebP).');
      return;
    }
    const total = getTotalSlots();
    let cursor = startIndex;

    files.forEach((file) => {
      if (cursor >= total) return;
      const targetIdx = cursor++;
      const reader = new FileReader();
      reader.onload = async (ev) => {
        const dataUrl = ev.target.result;
        await ensureImageLoaded(dataUrl);
        state.items[targetIdx] = {
          image: dataUrl,
          title: file.name.replace(/\.[^/.]+$/, ''),
          rating: state.items[targetIdx]?.rating || 0,
        };
        selectedSlot = findNextSlot(Math.min(targetIdx + 1, total - 1));
        render();
      };
      reader.readAsDataURL(file);
    });
    showToast(`Added ${Math.min(files.length, total - startIndex)} image(s)`);
  }

  // Export High-Resolution PNG or JPG
  function exportImage(format = 'png') {
    const exportCanvas = document.createElement('canvas');
    window.WrapUp.renderWrapUp(exportCanvas, state, imageCache, {
      showPlaceholders: false,
      selectedIndex: -1,
    });

    try {
      const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
      const dataUrl = exportCanvas.toDataURL(mime, 0.95);
      const link = document.createElement('a');
      const slug = (state.title || 'wrapup')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      link.download = `${slug || 'wrapup'}-${state.aspectRatio}.${format}`;
      link.href = dataUrl;
      link.click();
      showToast(`Exported ${exportCanvas.width}×${exportCanvas.height} ${format.toUpperCase()}!`);
    } catch (err) {
      console.error(err);
      showToast(
        'Browser blocked export due to remote image CORS. Run start-server.ps1 (localhost) or upload local cover files!',
        5500
      );
    }
  }

  // Build Theme Cards
  function initThemePicker() {
    const container = document.getElementById('themeGrid');
    container.innerHTML = '';
    Object.values(window.WrapUp.THEMES).forEach((t) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'theme-card' + (state.theme === t.id ? ' active' : '');
      btn.dataset.theme = t.id;
      btn.innerHTML = `
        <div class="theme-swatches">
          <span style="background:${t.swatch[0]}"></span>
          <span style="background:${t.swatch[1]}"></span>
          <span style="background:${t.swatch[2]}"></span>
        </div>
        <div class="theme-info">
          <strong>${t.name}</strong>
          <span>${t.description}</span>
        </div>
      `;
      btn.addEventListener('click', () => {
        state.customTemplate = null;
        adjustSlotsMode = false;
        state.theme = t.id;
        state.customBg = '';
        state.customAccent = '';
        state.customText = '';
        state.fontPairing = '';
        syncFormControls();
        updateActiveButtons();
        render();
      });
      container.appendChild(btn);
    });
  }

  function updateActiveButtons() {
    document.querySelectorAll('.theme-card').forEach((el) => {
      el.classList.toggle('active', el.dataset.theme === state.theme);
    });
    document.querySelectorAll('[data-ratio]').forEach((el) => {
      el.classList.toggle('active', el.dataset.ratio === state.aspectRatio);
    });
    document.querySelectorAll('[data-grid]').forEach((el) => {
      el.classList.toggle('active', el.dataset.grid === `${state.cols}x${state.rows}`);
    });
    document.querySelectorAll('[data-shape]').forEach((el) => {
      el.classList.toggle('active', el.dataset.shape === state.coverShape);
    });
  }

  function syncFormControls() {
    const theme = window.WrapUp.THEMES[state.theme] || window.WrapUp.THEMES.celestialNoir;
    document.getElementById('colsInput').value = state.cols;
    document.getElementById('rowsInput').value = state.rows;
    document.getElementById('gapInput').value = state.gap;
    document.getElementById('gapVal').textContent = `${state.gap}px`;
    document.getElementById('radiusInput').value = state.cornerRadius;
    document.getElementById('radiusVal').textContent = `${state.cornerRadius}px`;

    document.getElementById('titleInput').value = state.title || '';
    document.getElementById('subtitleInput').value = state.subtitle || '';
    document.getElementById('creditInput').value = state.credit || '';
    document.getElementById('footerInput').value = state.footer || '';

    document.getElementById('fontSelect').value = state.fontPairing || theme.fontPairing;
    document.getElementById('bgColorInput').value = state.customBg || theme.bg;
    document.getElementById('accentColorInput').value = state.customAccent || theme.accent;
    document.getElementById('textColorInput').value = state.customText || theme.text;
    document.getElementById('showRatingsToggle').checked = Boolean(state.showRatings);
    updateActiveButtons();
  }

  function renderSavedTemplatesList() {
    const listEl = document.getElementById('savedTemplatesList');
    const templates = getSavedTemplates();
    if (!templates.length) {
      listEl.innerHTML = '<p class="muted-hint">No saved templates yet.</p>';
      return;
    }
    listEl.innerHTML = '';
    templates.forEach((tpl, idx) => {
      const row = document.createElement('div');
      row.className = 'saved-tpl-row';
      row.innerHTML = `
        <button type="button" class="saved-tpl-load">${tpl.name}</button>
        <button type="button" class="saved-tpl-del" title="Delete">&times;</button>
      `;
      row.querySelector('.saved-tpl-load').addEventListener('click', () => {
        const keepItems = state.items;
        state = { ...structuredClone(DEFAULT_STATE), ...tpl.config, items: keepItems };
        syncFormControls();
        render();
        showToast(`Loaded template "${tpl.name}"`);
      });
      row.querySelector('.saved-tpl-del').addEventListener('click', () => {
        const updated = getSavedTemplates().filter((_, i) => i !== idx);
        saveTemplatesList(updated);
        renderSavedTemplatesList();
      });
      listEl.appendChild(row);
    });
  }

  // Search UI
  async function runSearch() {
    const input = document.getElementById('searchInput');
    const status = document.getElementById('searchStatus');
    const grid = document.getElementById('searchResults');
    const q = input.value.trim();
    if (!q) return;

    status.textContent = `Searching ${activeMediaType}...`;
    grid.innerHTML = '';

    try {
      const results = await window.WrapUp.searchMedia(activeMediaType, q);
      if (!results.length) {
        status.textContent = 'No covers found. Try another title or upload an image below.';
        return;
      }
      status.textContent = `Found ${results.length} covers — tap one to add to Slot ${selectedSlot + 1}`;
      results.forEach((item) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'search-card';
        card.innerHTML = `
          <img src="${item.thumb}" alt="${item.title.replace(/"/g, '&quot;')}" loading="lazy" />
          <div class="search-meta">
            <span class="search-title">${item.title}</span>
            <span class="search-sub">${item.subtitle}${item.year ? ` (${item.year})` : ''}</span>
          </div>
        `;
        card.addEventListener('click', async () => {
          card.classList.add('adding');
          await setSlotItem(selectedSlot, item.image, item.title);
          card.classList.remove('adding');
          status.textContent = `Added "${item.title}"! Next target: Slot ${selectedSlot + 1}`;
        });
        grid.appendChild(card);
      });
    } catch (err) {
      status.textContent = 'Search failed (check internet connection). You can still upload local images!';
    }
  }

  function bindEvents() {
    // Custom Template Upload & Auto-Detect
    const uploadTemplateBtn = document.getElementById('uploadTemplateBtn');
    const customTemplateInput = document.getElementById('customTemplateInput');
    const removeTemplateBtn = document.getElementById('removeTemplateBtn');

    function handleCustomTemplateFile(file) {
      if (!file || !file.type.startsWith('image/')) {
        showToast('Please select an image file (PNG or JPG).');
        return;
      }
      const reader = new FileReader();
      reader.onload = async (ev) => {
        const dataUrl = ev.target.result;
        await ensureImageLoaded(dataUrl);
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
          showTextOverlay: false,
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

    if (uploadTemplateBtn && customTemplateInput) {
      uploadTemplateBtn.addEventListener('click', () => customTemplateInput.click());
      customTemplateInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files[0]) {
          handleCustomTemplateFile(e.target.files[0]);
        }
        customTemplateInput.value = '';
      });
    }

    if (removeTemplateBtn) {
      removeTemplateBtn.addEventListener('click', () => {
        state.customTemplate = null;
        adjustSlotsMode = false;
        render();
        showToast('Switched back to built-in themes');
      });
    }

    const adjustSlotsBtn = document.getElementById('adjustSlotsBtn');
    if (adjustSlotsBtn) {
      adjustSlotsBtn.addEventListener('click', () => {
        adjustSlotsMode = !adjustSlotsMode;
        swapSourceSlot = null;
        render();
      });
    }

    // Match All Slots to Selected Slot's Size (centered in place)
    const matchAllSizesBtn = document.getElementById('matchAllSizesBtn');
    if (matchAllSizesBtn) {
      matchAllSizesBtn.addEventListener('click', () => {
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
    }

    // Precision Width & Height sliders for selected slot
    const slotWidthSlider = document.getElementById('slotWidthSlider');
    const slotHeightSlider = document.getElementById('slotHeightSlider');
    if (slotWidthSlider) {
      slotWidthSlider.addEventListener('input', (e) => {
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
    }
    if (slotHeightSlider) {
      slotHeightSlider.addEventListener('input', (e) => {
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
    }

    // Fit Uniform Grid to Custom Template Area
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

    [
      ['tplTopSlider', 'tplTopVal'],
      ['tplBottomSlider', 'tplBottomVal'],
      ['tplSideSlider', 'tplSideVal'],
      ['tplGapSlider', 'tplGapVal'],
    ].forEach(([sliderId, valId]) => {
      const el = document.getElementById(sliderId);
      const valEl = document.getElementById(valId);
      if (el) {
        el.addEventListener('input', () => {
          if (valEl) valEl.textContent = `${el.value}%`;
          applyCustomTemplateGrid();
        });
      }
    });

    const applyGridFitBtn = document.getElementById('applyGridFitBtn');
    if (applyGridFitBtn) {
      applyGridFitBtn.addEventListener('click', () => {
        applyCustomTemplateGrid();
        showToast(`Fitted ${state.cols}×${state.rows} grid to template!`);
      });
    }

    const redetectSlotsBtn = document.getElementById('redetectSlotsBtn');
    if (redetectSlotsBtn) {
      redetectSlotsBtn.addEventListener('click', () => {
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
    }

    const addSlotBtn = document.getElementById('addSlotBtn');
    if (addSlotBtn) {
      addSlotBtn.addEventListener('click', () => {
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
    }

    const deleteSlotBtn = document.getElementById('deleteSlotBtn');
    if (deleteSlotBtn) {
      deleteSlotBtn.addEventListener('click', () => {
        if (!state.customTemplate || state.customTemplate.slots.length <= 1) return;
        state.customTemplate.slots.splice(selectedSlot, 1);
        state.items.splice(selectedSlot, 1);
        selectedSlot = Math.max(0, selectedSlot - 1);
        render();
        showToast('Removed slot');
      });
    }

    const drawBehindToggle = document.getElementById('drawBehindToggle');
    if (drawBehindToggle) {
      drawBehindToggle.addEventListener('change', (e) => {
        if (!state.customTemplate) return;
        state.customTemplate.drawBehind = e.target.checked;
        render();
      });
    }

    const tplTextOverlayToggle = document.getElementById('tplTextOverlayToggle');
    if (tplTextOverlayToggle) {
      tplTextOverlayToggle.addEventListener('change', (e) => {
        if (!state.customTemplate) return;
        state.customTemplate.showTextOverlay = e.target.checked;
        render();
      });
    }

    // Sidebar tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
      });
    });

    // Aspect ratio pills
    document.querySelectorAll('[data-ratio]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.aspectRatio = btn.dataset.ratio;
        updateActiveButtons();
        render();
      });
    });

    // Grid presets
    document.querySelectorAll('[data-grid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [c, r] = btn.dataset.grid.split('x').map(Number);
        state.cols = c;
        state.rows = r;
        syncFormControls();
        if (state.customTemplate) applyCustomTemplateGrid();
        else render();
      });
    });

    // Cover shape pills
    document.querySelectorAll('[data-shape]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.coverShape = btn.dataset.shape;
        updateActiveButtons();
        if (state.customTemplate) applyCustomTemplateGrid();
        else render();
      });
    });

    // Custom grid & sliders
    document.getElementById('colsInput').addEventListener('input', (e) => {
      state.cols = Math.max(1, Math.min(6, Number(e.target.value) || 3));
      updateActiveButtons();
      if (state.customTemplate) applyCustomTemplateGrid();
      else render();
    });
    document.getElementById('rowsInput').addEventListener('input', (e) => {
      state.rows = Math.max(1, Math.min(6, Number(e.target.value) || 3));
      updateActiveButtons();
      if (state.customTemplate) applyCustomTemplateGrid();
      else render();
    });
    document.getElementById('gapInput').addEventListener('input', (e) => {
      state.gap = Number(e.target.value);
      document.getElementById('gapVal').textContent = `${state.gap}px`;
      render();
    });
    document.getElementById('radiusInput').addEventListener('input', (e) => {
      state.cornerRadius = Number(e.target.value);
      document.getElementById('radiusVal').textContent = `${state.cornerRadius}px`;
      render();
    });

    // Text inputs
    ['title', 'subtitle', 'credit', 'footer'].forEach((field) => {
      document.getElementById(`${field}Input`).addEventListener('input', (e) => {
        state[field] = e.target.value;
        render();
      });
    });

    // Font & colors
    document.getElementById('fontSelect').addEventListener('change', (e) => {
      state.fontPairing = e.target.value;
      render();
    });
    document.getElementById('bgColorInput').addEventListener('input', (e) => {
      state.customBg = e.target.value;
      render();
    });
    document.getElementById('accentColorInput').addEventListener('input', (e) => {
      state.customAccent = e.target.value;
      render();
    });
    document.getElementById('textColorInput').addEventListener('input', (e) => {
      state.customText = e.target.value;
      render();
    });
    document.getElementById('resetColorsBtn').addEventListener('click', () => {
      state.customBg = '';
      state.customAccent = '';
      state.customText = '';
      state.fontPairing = '';
      syncFormControls();
      render();
    });
    document.getElementById('showRatingsToggle').addEventListener('change', (e) => {
      state.showRatings = e.target.checked;
      render();
    });

    // Media type pills
    document.querySelectorAll('[data-media]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeMediaType = btn.dataset.media;
        document.querySelectorAll('[data-media]').forEach((b) => b.classList.toggle('active', b === btn));
        const input = document.getElementById('searchInput');
        if (activeMediaType === 'books') input.placeholder = 'Search book title or author...';
        else if (activeMediaType === 'movies') input.placeholder = 'Search movie title...';
        else input.placeholder = 'Search album or artist...';
      });
    });

    document.getElementById('searchForm').addEventListener('submit', (e) => {
      e.preventDefault();
      runSearch();
    });

    // File uploads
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

    // Slot inspector actions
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

    document.getElementById('clearSlotBtn').addEventListener('click', () => {
      state.items[selectedSlot] = null;
      swapSourceSlot = null;
      render();
    });

    const swapSlotBtn = document.getElementById('swapSlotBtn');
    if (swapSlotBtn) {
      swapSlotBtn.addEventListener('click', () => {
        if (swapSourceSlot !== null) {
          swapSourceSlot = null;
        } else {
          swapSourceSlot = selectedSlot;
          showToast(`Tap any other slot to swap with Slot ${selectedSlot + 1}`);
        }
        updateSlotInspector();
      });
    }

    // Mobile overflow menu
    const moreMenuBtn = document.getElementById('moreMenuBtn');
    const moreMenu = document.getElementById('moreMenu');
    if (moreMenuBtn && moreMenu) {
      moreMenuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = !moreMenu.hidden;
        moreMenu.hidden = isOpen;
        moreMenuBtn.setAttribute('aria-expanded', String(!isOpen));
      });
      document.addEventListener('click', () => {
        if (!moreMenu.hidden) {
          moreMenu.hidden = true;
          moreMenuBtn.setAttribute('aria-expanded', 'false');
        }
      });
      moreMenu.querySelectorAll('[data-menu-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
          moreMenu.hidden = true;
          moreMenuBtn.setAttribute('aria-expanded', 'false');
          const action = btn.dataset.menuAction;
          if (action === 'export-jpg') exportImage('jpg');
          else if (action === 'save-template') document.getElementById('saveTemplateBtn').click();
          else if (action === 'load-sample') document.getElementById('loadSampleBtn').click();
          else if (action === 'clear-all') document.getElementById('clearAllBtn').click();
        });
      });
    }

    // Mobile bottom sheet expand/collapse toggle
    const sheetToggleBtn = document.getElementById('sheetToggleBtn');
    const workspaceEl = document.getElementById('workspace');
    if (sheetToggleBtn && workspaceEl) {
      sheetToggleBtn.addEventListener('click', () => {
        workspaceEl.classList.toggle('sheet-expanded');
        setTimeout(syncOverlayBounds, 250);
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

    // Top bar actions
    document.getElementById('loadSampleBtn').addEventListener('click', async () => {
      const sampleItems = SAMPLE_BOOKS.map(([title, author, bg1, bg2, acc, txt, rating]) => ({
        image: createSampleCoverSvg(title, author, bg1, bg2, acc, txt),
        title: title.replace('\n', ' '),
        rating,
      }));
      state.items = sampleItems;
      await preloadAllImages();
      render();
      showToast('Loaded 9 sample covers!');
    });

    document.getElementById('clearAllBtn').addEventListener('click', () => {
      state.items = [];
      selectedSlot = 0;
      render();
      showToast('Cleared all covers');
    });

    document.getElementById('saveTemplateBtn').addEventListener('click', () => {
      const name = prompt('Name your template preset:', `${state.title || 'My'} Wrap-Up`);
      if (!name || !name.trim()) return;
      const { items, ...config } = state;
      const list = getSavedTemplates();
      list.unshift({ name: name.trim(), config });
      saveTemplatesList(list.slice(0, 15));
      renderSavedTemplatesList();
      showToast(`Saved template "${name.trim()}"`);
    });

    document.getElementById('exportPngBtn').addEventListener('click', () => exportImage('png'));
    document.getElementById('exportJpgBtn').addEventListener('click', () => exportImage('jpg'));

    window.addEventListener('resize', syncOverlayBounds);
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(syncOverlayBounds).observe(canvas);
    }
  }

  async function init() {
    initThemePicker();
    syncFormControls();
    renderSavedTemplatesList();
    bindEvents();

    // If first visit (no items yet), load sample covers so the user sees a complete graphic immediately
    if (!state.items || state.items.every((it) => !it || !it.image)) {
      state.items = SAMPLE_BOOKS.map(([title, author, bg1, bg2, acc, txt, rating]) => ({
        image: createSampleCoverSvg(title, author, bg1, bg2, acc, txt),
        title: title.replace('\n', ' '),
        rating,
      }));
    }

    await preloadAllImages();
    render();

    // Re-render once Google Fonts finish loading so canvas uses exact typography
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => render());
    }
  }

  init();
})();
