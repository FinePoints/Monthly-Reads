(function () {
  window.WrapUp = window.WrapUp || {};

  const isLocalHttp =
    window.location.protocol === 'http:' || window.location.protocol === 'https:';

  function getProxiedImageUrl(url) {
    if (!url || url.startsWith('data:') || url.startsWith('blob:')) return url;
    if (isLocalHttp && window.location.hostname === 'localhost') {
      return `/api/proxy-image?url=${encodeURIComponent(url)}`;
    }
    return url;
  }

  async function searchBooks(query) {
    const q = encodeURIComponent(query.trim());
    const results = [];
    const seen = new Set();

    const tasks = [
      // Open Library Search
      fetch(`https://openlibrary.org/search.json?q=${q}&limit=16&fields=title,author_name,cover_i,first_publish_year`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data || !Array.isArray(data.docs)) return;
          for (const doc of data.docs) {
            if (!doc.cover_i) continue;
            const key = `${(doc.title || '').toLowerCase()}|${(doc.author_name?.[0] || '').toLowerCase()}`;
            if (seen.has(key)) continue;
            seen.add(key);
            results.push({
              title: doc.title || 'Untitled',
              subtitle: doc.author_name ? doc.author_name[0] : '',
              year: doc.first_publish_year || '',
              thumb: `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`,
              image: `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`,
              source: 'Open Library',
            });
          }
        })
        .catch(() => {}),

      // Google Books Search
      fetch(`https://www.googleapis.com/books/v1/volumes?q=${q}&maxResults=12`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data || !Array.isArray(data.items)) return;
          for (const item of data.items) {
            const info = item.volumeInfo || {};
            const links = info.imageLinks || {};
            const rawThumb = links.thumbnail || links.smallThumbnail;
            if (!rawThumb) continue;
            const cleanUrl = rawThumb
              .replace(/^http:\/\//i, 'https://')
              .replace(/&edge=curl/gi, '');
            const highRes = cleanUrl.replace(/zoom=\d/i, 'zoom=2');
            const key = `${(info.title || '').toLowerCase()}|${(info.authors?.[0] || '').toLowerCase()}`;
            if (seen.has(key)) continue;
            seen.add(key);
            results.push({
              title: info.title || 'Untitled',
              subtitle: info.authors ? info.authors[0] : '',
              year: info.publishedDate ? info.publishedDate.slice(0, 4) : '',
              thumb: cleanUrl,
              image: highRes,
              source: 'Google Books',
            });
          }
        })
        .catch(() => {}),
    ];

    await Promise.all(tasks);
    return results.slice(0, 24);
  }

  async function searchMovies(query) {
    const q = encodeURIComponent(query.trim());
    const resp = await fetch(
      `https://itunes.apple.com/search?term=${q}&media=movie&limit=20`
    );
    if (!resp.ok) throw new Error('Movie search failed');
    const data = await resp.json();
    return (data.results || [])
      .filter((r) => r.artworkUrl100)
      .map((r) => ({
        title: r.trackName || r.collectionName || 'Untitled',
        subtitle: r.artistName || '',
        year: r.releaseDate ? r.releaseDate.slice(0, 4) : '',
        thumb: r.artworkUrl100.replace('100x100bb', '300x450bb'),
        image: r.artworkUrl100.replace('100x100bb', '600x900bb'),
        source: 'Movies',
      }));
  }

  async function searchAlbums(query) {
    const q = encodeURIComponent(query.trim());
    const resp = await fetch(
      `https://itunes.apple.com/search?term=${q}&entity=album&limit=20`
    );
    if (!resp.ok) throw new Error('Album search failed');
    const data = await resp.json();
    return (data.results || [])
      .filter((r) => r.artworkUrl100)
      .map((r) => ({
        title: r.collectionName || 'Untitled',
        subtitle: r.artistName || '',
        year: r.releaseDate ? r.releaseDate.slice(0, 4) : '',
        thumb: r.artworkUrl100.replace('100x100bb', '300x300bb'),
        image: r.artworkUrl100.replace('100x100bb', '600x600bb'),
        source: 'Albums',
      }));
  }

  async function searchMedia(mediaType, query) {
    if (!query || !query.trim()) return [];
    if (mediaType === 'movies') return searchMovies(query);
    if (mediaType === 'albums') return searchAlbums(query);
    return searchBooks(query);
  }

  /**
   * Loads an image cleanly for canvas rendering, trying CORS-enabled first.
   */
  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const targetUrl = getProxiedImageUrl(url);
      const img = new Image();
      if (!targetUrl.startsWith('data:') && !targetUrl.startsWith('blob:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => resolve({ img, tainted: false });
      img.onerror = () => {
        // Fallback without crossOrigin if remote host doesn't send CORS headers
        if (img.crossOrigin) {
          const fallback = new Image();
          fallback.onload = () => resolve({ img: fallback, tainted: true });
          fallback.onerror = () => reject(new Error('Failed to load image'));
          fallback.src = url;
        } else {
          reject(new Error('Failed to load image'));
        }
      };
      img.src = targetUrl;
    });
  }

  window.WrapUp.searchMedia = searchMedia;
  window.WrapUp.loadImage = loadImage;
})();
