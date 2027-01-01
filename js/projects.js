(function () {
  function localDay(timestamp = Date.now()) {
    const date = new Date(timestamp);
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((value) => String(value).padStart(2, '0')).join('-');
  }

  function monthLabel(value) {
    const [year, month] = value.split('-').map(Number);
    return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' })
      .format(new Date(year, month - 1, 1));
  }

  function bindDrafts({ current, list, change, saveName }) {
    const form = document.getElementById('draftForm');
    const name = document.getElementById('draftName');
    const month = document.getElementById('draftMonth');
    const listEl = document.getElementById('draftList');
    const status = document.getElementById('draftStatus');
    const duplicate = document.getElementById('duplicateDraftBtn');

    async function refresh() {
      const active = current();
      name.value = active.name || '';
      month.value = active.month;
      duplicate.disabled = !active.hasTemplate;
      const drafts = await list();
      listEl.replaceChildren(...drafts.map((draft) => {
        const row = document.createElement('article');
        const label = document.createElement('strong');
        label.textContent = draft.name;
        const detail = document.createElement('p');
        detail.className = 'muted-hint';
        detail.textContent = monthLabel(draft.month);
        const open = document.createElement('button');
        open.className = 'btn btn-secondary btn-sm';
        open.type = 'button';
        open.textContent = draft.id === active.id ? 'Current Draft' : 'Open Draft';
        open.disabled = draft.id === active.id;
        open.setAttribute('aria-label', open.disabled ? 'Current draft' : `Open draft ${draft.name}`);
        open.addEventListener('click', () => perform(() => change('open', draft)));
        row.append(label, detail, open);
        return row;
      }));
      status.textContent = drafts.length ? '' : 'Name this draft to find it here later.';
    }

    let busy = false;
    async function perform(action) {
      if (busy) return;
      busy = true;
      try {
        await action();
        await refresh();
      } catch {
        status.textContent = 'Could not access saved drafts. Check browser storage and try again.';
      } finally {
        busy = false;
      }
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (name.value.trim()) perform(() => saveName(name.value.trim(), month.value));
    });
    duplicate.addEventListener('click', () => perform(() => change('duplicate', {
      name: name.value.trim() || current().name || 'Untitled wrap-up',
      month: month.value || current().month,
    })));
    document.getElementById('newDraftBtn').addEventListener('click', () => {
      perform(() => change('new', { month: localDay().slice(0, 7) }));
    });
    document.querySelector('[data-tab="drafts"]').addEventListener('click', () => perform(() => {}));
  }

  function bindSharing({ getSettings, prepare, save, download }) {
    const dialog = document.getElementById('shareDialog');
    const preview = document.getElementById('sharePreview');
    const stars = document.getElementById('shareStarsToggle');
    const spice = document.getElementById('shareSpiceToggle');
    const share = document.getElementById('nativeShareBtn');
    const downloadBtn = document.getElementById('shareDownloadBtn');
    const status = document.getElementById('shareStatus');
    let prepared;

    function updatePreview() {
      prepared = null;
      try {
        prepared = prepare({ showRatings: stars.checked, showSpice: spice.checked });
        preview.src = prepared.dataUrl;
        share.hidden = true;
        if (navigator.share && navigator.canShare) {
          const content = prepared.dataUrl.split(',')[1];
          const bytes = Uint8Array.from(atob(content), (character) => character.charCodeAt(0));
          prepared.file = new File([bytes], prepared.filename, { type: 'image/png' });
          share.hidden = !navigator.canShare({ files: [prepared.file] });
        }
        downloadBtn.disabled = false;
        status.textContent = share.hidden ? 'Download the image to share it from this browser.' : '';
      } catch {
        prepared = null;
        preview.removeAttribute('src');
        share.hidden = true;
        downloadBtn.disabled = true;
        status.textContent = 'Could not render the preview. Try uploading any online covers as files.';
      }
    }

    document.getElementById('openDownloadBtn').addEventListener('click', () => {
      const settings = getSettings();
      if (!settings) return;
      stars.checked = settings.showRatings;
      spice.checked = settings.showSpice;
      updatePreview();
      dialog.showModal();
    });
    stars.addEventListener('change', updatePreview);
    spice.addEventListener('change', updatePreview);
    share.addEventListener('click', async () => {
      if (!prepared) return;
      const snapshot = prepared;
      share.disabled = true;
      try {
        await navigator.share({ files: [snapshot.file], title: snapshot.title });
        dialog.close();
        save(snapshot, 'Shared');
      } catch (error) {
        if (error.name !== 'AbortError') status.textContent = 'Sharing failed. You can download the preview instead.';
      } finally {
        share.disabled = false;
      }
    });
    downloadBtn.addEventListener('click', () => {
      if (!prepared) return;
      download(prepared);
      dialog.close();
    });
    document.getElementById('closeShareBtn').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      preview.removeAttribute('src');
      prepared = null;
    });
  }

  Object.assign(window.WrapUp, { localDay, monthLabel, bindDrafts, bindSharing });
})();
