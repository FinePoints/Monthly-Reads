(function () {
  function isbnForRead(read) {
    if (read.isbn) return read.isbn;
    // Recover the ISBN from cover links created by earlier CSV imports.
    return /^https:\/\/covers\.openlibrary\.org\/b\/isbn\/([0-9X]+)-[SML]\.jpg(?:\?|$)/i.exec(read.image || '')?.[1] || '';
  }

  function bindCoverFinder({ saveCover, onSaved }) {
    const dialog = document.getElementById('coverFinderDialog');
    const form = document.getElementById('coverFinderForm');
    const bookLabel = document.getElementById('coverFinderBook');
    const input = document.getElementById('coverFinderQuery');
    const searchButton = document.getElementById('coverFinderSearchBtn');
    const status = document.getElementById('coverFinderStatus');
    const results = document.getElementById('coverFinderResults');
    const upload = document.getElementById('uploadLibraryCoverBtn');
    const fileInput = document.getElementById('libraryCoverFile');
    let activeRead;
    let revision = 0;
    let saving = false;

    function stillOpen(request) {
      return dialog.open && revision === request;
    }

    async function chooseCover(getUrl, thumbnail, editionISBN) {
      if (!activeRead || saving) return;
      const read = activeRead;
      const request = ++revision;
      saving = true;
      searchButton.disabled = true;
      upload.disabled = true;
      results.querySelectorAll('button').forEach((button) => { button.disabled = true; });
      status.textContent = 'Checking that this cover can be used in a wrap-up…';
      try {
        let image = await getUrl();
        try {
          await window.WrapUp.loadImage(image, { exportableOnly: true, useProxy: false });
        } catch (error) {
          if (!thumbnail || thumbnail === image) throw error;
          image = thumbnail;
          await window.WrapUp.loadImage(image, { exportableOnly: true, useProxy: false });
        }
        if (!stillOpen(request)) return;
        try {
          await saveCover(read, image, editionISBN || isbnForRead(read));
        } catch {
          if (stillOpen(request)) status.textContent = 'Could not save the cover. Reopen this book and try again.';
          return;
        }
        if (stillOpen(request)) dialog.close();
        await onSaved(read);
      } catch {
        if (stillOpen(request)) status.textContent = 'This cover could not be used in an export. Choose another or upload an image.';
      } finally {
        if (revision === request) {
          saving = false;
          searchButton.disabled = false;
          upload.disabled = false;
          results.querySelectorAll('button').forEach((button) => { button.disabled = false; });
        }
      }
    }

    async function search() {
      const query = input.value.trim();
      if (!query || !activeRead || saving) return;
      const read = activeRead;
      const request = ++revision;
      results.replaceChildren();
      status.textContent = 'Searching for editions…';
      try {
        let books = await window.WrapUp.searchMedia('books', query);
        if (!books.length && query === isbnForRead(read)) {
          if (!stillOpen(request)) return;
          books = await window.WrapUp.searchMedia('books', [read.title, read.author].filter(Boolean).join(' '));
        }
        if (!stillOpen(request)) return;
        status.textContent = !books.length
          ? 'No covers found. Try a different search or upload an image.'
          : books[0].isbn
            ? 'Exact ISBN match. Select a cover to save it.'
            : 'Select the edition you want to save.';
        for (const book of books) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'search-card';
          const image = document.createElement('img');
          image.alt = '';
          image.loading = 'lazy';
          image.src = book.thumb;
          const title = document.createElement('strong');
          title.className = 'search-title';
          title.textContent = book.title;
          const source = document.createElement('span');
          source.className = 'search-source';
          source.textContent = [book.source, book.year].filter(Boolean).join(' · ');
          button.setAttribute('aria-label', `Save cover for ${book.title} from ${book.source}`);
          button.append(image, title, source);
          button.addEventListener('click', () => chooseCover(() => book.image, book.thumb, book.isbn));
          results.append(button);
        }
      } catch {
        if (stillOpen(request)) status.textContent = 'Search failed. Try again or upload an image.';
      }
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      search();
    });
    upload.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      const file = fileInput.files[0];
      fileInput.value = '';
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        status.textContent = 'Choose an image file.';
        return;
      }
      chooseCover(() => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      }));
    });
    document.getElementById('closeCoverFinderBtn').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      revision++;
      activeRead = null;
      saving = false;
      searchButton.disabled = false;
      upload.disabled = false;
    });

    return function openCoverFinder(read) {
      activeRead = read;
      bookLabel.textContent = [read.title, read.author].filter(Boolean).join(' · ');
      input.value = isbnForRead(read) || [read.title, read.author].filter(Boolean).join(' ');
      dialog.showModal();
      search();
    };
  }

  Object.assign(window.WrapUp, { isbnForRead, bindCoverFinder });
})();
