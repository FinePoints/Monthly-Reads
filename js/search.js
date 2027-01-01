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

  async function fetchBookData(url) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6500);
    try {
      const response = await fetch(url, { signal: controller.signal });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  function normalizeISBN(value) {
    const isbn = String(value || '').replace(/^isbn(?:-1[03])?[:\s]*/i, '').replace(/[\s-]/g, '').toUpperCase();
    if (/^\d{9}[\dX]$/.test(isbn)) {
      const sum = Array.from(isbn, (digit, index) => (digit === 'X' ? 10 : Number(digit)) * (10 - index))
        .reduce((a, b) => a + b, 0);
      if (sum % 11) return '';
      const prefix = '978' + isbn.slice(0, 9);
      const check = Array.from(prefix, (digit, index) => Number(digit) * (index % 2 ? 3 : 1))
        .reduce((a, b) => a + b, 0);
      return prefix + ((10 - check % 10) % 10);
    }
    if (!/^97[89]\d{10}$/.test(isbn)) return '';
    const sum = Array.from(isbn, (digit, index) => Number(digit) * (index % 2 ? 3 : 1))
      .reduce((a, b) => a + b, 0);
    return sum % 10 ? '' : isbn;
  }

  function httpsCover(value) {
    return typeof value === 'string' && /^https?:\/\//i.test(value)
      ? value.replace(/^http:\/\//i, 'https://')
      : '';
  }

  async function findExactBooks(query, isbn) {
    const raw = query.replace(/^isbn(?:-1[03])?[:\s]*/i, '').replace(/[\s-]/g, '').toUpperCase();
    const codes = [...new Set([raw, isbn])];
    const keys = codes.map((code) => 'ISBN:' + code);
    const [openLibrary, google] = await Promise.all([
      fetchBookData('https://openlibrary.org/api/books?format=json&jscmd=data&bibkeys=' + encodeURIComponent(keys.join(','))),
      fetchBookData('https://www.googleapis.com/books/v1/volumes?maxResults=10&q=' + encodeURIComponent('isbn:' + isbn)),
    ]);
    const catalog = keys.map((key) => openLibrary?.[key]).find(Boolean);
    const result = [];
    const cover = httpsCover(catalog?.cover?.large || catalog?.cover?.medium || catalog?.cover?.small);
    if (cover) {
      result.push({
        title: catalog.title || 'ISBN ' + isbn,
        subtitle: catalog.authors?.[0]?.name || '',
        year: /\b\d{4}\b/.exec(catalog.publish_date || '')?.[0] || '',
        thumb: httpsCover(catalog.cover.medium) || cover,
        image: cover,
        source: 'Open Library',
        isbn,
      });
    }
    const editions = (google?.items || []).filter(({ volumeInfo }) =>
      volumeInfo?.industryIdentifiers?.some(({ identifier }) => normalizeISBN(identifier) === isbn));
    result.push(...googleResults(editions).map((book) => ({ ...book, isbn })));
    return {
      results: result.filter((book, index) => result.findIndex((other) => other.image === book.image) === index),
      title: catalog?.title || editions[0]?.volumeInfo?.title,
      author: catalog?.authors?.[0]?.name || editions[0]?.volumeInfo?.authors?.[0],
    };
  }

  function googleResults(items) {
    return items.flatMap(({ volumeInfo: info = {} }) => {
      const thumb = httpsCover(info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail).replace(/&edge=curl/gi, '');
      const ids = info.industryIdentifiers || [];
      const isbn = ids.map((x) => normalizeISBN(x.identifier)).find(Boolean) || '';
      const authors = Array.isArray(info.authors) ? info.authors.filter(Boolean) : [];
      const totalPages = Number(info.pageCount || 0) || 0;
      const description = stripHtml(info.description || '').slice(0, 5000);
      const genres = mapSubjectsToGenres(info.categories || []);
      return thumb ? [{
        title: info.title || 'Untitled',
        subtitle: authors[0] || '',
        authors,
        author: authors.join(', '),
        year: info.publishedDate?.slice(0, 4) || '',
        thumb,
        image: thumb.replace(/zoom=\d/i, 'zoom=2'),
        source: 'Google Books',
        ...(isbn ? { isbn } : {}),
        ...(totalPages ? { totalPages } : {}),
        ...(description ? { description } : {}),
        ...(genres.length ? { genres } : {}),
        format: 'print',
      }] : [];
    });
  }

  async function searchBooks(query, { keepAlternates = false } = {}) {
    const isbn = normalizeISBN(query);
    let search = query;
    if (isbn) {
      const exact = await findExactBooks(query, isbn);
      if (exact.results.length) return exact.results;
      if (exact.title) search = [exact.title, exact.author].filter(Boolean).join(' ');
    }

    const q = encodeURIComponent(search.trim());
    const [openLibrary, google, apple] = await Promise.all([
      fetchBookData('https://openlibrary.org/search.json?q=' + q + '&limit=16&fields=title,author_name,cover_i,first_publish_year,isbn,number_of_pages_median,subject'),
      fetchBookData('https://www.googleapis.com/books/v1/volumes?q=' + q + '&maxResults=12'),
      fetchBookData('https://itunes.apple.com/search?term=' + q + '&media=ebook&entity=ebook&limit=12'),
    ]);
    const openResults = (openLibrary?.docs || []).filter((doc) => Number.isInteger(doc.cover_i)).map((doc) => {
      const authors = Array.isArray(doc.author_name) ? doc.author_name.filter(Boolean) : [];
      const isbn = (doc.isbn || []).map(normalizeISBN).find(Boolean) || '';
      const totalPages = Number(doc.number_of_pages_median || 0) || 0;
      const genres = mapSubjectsToGenres((doc.subject || []).slice(0, 20));
      return {
        title: doc.title || 'Untitled',
        subtitle: authors[0] || '',
        authors,
        author: authors.join(', '),
        year: doc.first_publish_year || '',
        thumb: 'https://covers.openlibrary.org/b/id/' + doc.cover_i + '-M.jpg',
        image: 'https://covers.openlibrary.org/b/id/' + doc.cover_i + '-L.jpg',
        source: 'Open Library',
        ...(isbn ? { isbn } : {}),
        ...(totalPages ? { totalPages } : {}),
        ...(genres.length ? { genres } : {}),
        format: 'print',
      };
    });
    const appleResults = (apple?.results || []).flatMap((book) => {
      const thumb = httpsCover(book.artworkUrl100);
      return book.kind === 'ebook' && thumb ? [{
        title: book.trackName || 'Untitled',
        subtitle: book.artistName || '',
        year: book.releaseDate?.slice(0, 4) || '',
        thumb,
        image: thumb.replace(/\/\d+x\d+bb(?=\.)/, '/600x600bb'),
        source: 'Apple Books',
      }] : [];
    });
    const seen = new Set();
    function takeUnique(results) {
      return results.filter((book) => {
        const key = [book.title, book.subtitle].map((value) => value.trim().toLowerCase()).join('|');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    const editions = [...openResults, ...googleResults(google?.items || [])];
    if (keepAlternates) return [...editions, ...appleResults];
    const primary = takeUnique(editions);
    const fallback = takeUnique(appleResults).slice(0, primary.length ? 6 : 12);
    return [...primary.slice(0, 24 - fallback.length), ...fallback];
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

  function requestImage(url, anonymous) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      if (anonymous) img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      const timeout = setTimeout(() => {
        img.onload = null;
        img.onerror = null;
        img.removeAttribute('src');
        reject(new Error('Image request timed out'));
      }, 10000);
      img.onload = () => {
        clearTimeout(timeout);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timeout);
        reject(new Error('Failed to load image'));
      };
      img.src = url;
    });
  }

  async function loadImage(url, { exportableOnly = false, useProxy = true } = {}) {
    const local = url.startsWith('data:') || url.startsWith('blob:');
    try {
      return { img: await requestImage(url, !local), tainted: false };
    } catch (error) {
      if (local || exportableOnly) throw error;
    }

    const proxy = useProxy ? getProxiedImageUrl(url) : url;
    if (proxy !== url) {
      try {
        return { img: await requestImage(proxy, false), tainted: false };
      } catch {
        // Keep the existing preview fallback if the local image proxy is unavailable.
      }
    }
    return { img: await requestImage(url, false), tainted: true };
  }

  const GENRE_MATCHERS = [
    ['Dark Romance', /\bdark romance\b/i],
    ['Romantasy', /\bromantasy\b|\bromantic fantasy\b/i],
    ['Sports Romance', /\bsports?\b.*\bromance\b|\bhockey\b|\bfootball\b/i],
    ['Paranormal', /\bparanormal\b|\bvampire\b|\bshifter\b|\bwerewolf\b/i],
    ['Historical', /\bhistorical\b|\bregency\b/i],
    ['Contemporary', /\bcontemporary\b|\bmodern romance\b|\bchick lit\b/i],
    ['Thriller', /\bthriller\b|\bsuspense\b/i],
    ['Mystery', /\bmystery\b|\bdetective\b|\bcrime\b/i],
    ['Sci-Fi', /\bsci-?fi\b|\bscience fiction\b|\bdystopia/i],
    ['Fantasy', /\bfantasy\b|\bmagic\b|\bdragon/i],
    ['Cozy', /\bcozy\b/i],
  ];

  function mapSubjectsToGenres(rawList) {
    const joined = (rawList || []).join(' | ');
    if (!joined) return [];
    const matched = [];
    for (const [genre, regex] of GENRE_MATCHERS) {
      if (regex.test(joined)) matched.push(genre);
    }
    return matched;
  }

  function stripHtml(text) {
    if (typeof text !== 'string') return '';
    return text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  async function lookupBookByISBN(rawValue) {
    const isbn = normalizeISBN(rawValue);
    if (!isbn) {
      throw new Error('INVALID_ISBN');
    }
    const raw = String(rawValue || '').replace(/^isbn(?:-1[03])?[:\s]*/i, '').replace(/[\s-]/g, '').toUpperCase();
    const codes = [...new Set([raw, isbn])];
    const keys = codes.map((code) => 'ISBN:' + code);

    const [openLibrary, google] = await Promise.all([
      fetchBookData('https://openlibrary.org/api/books?format=json&jscmd=data&bibkeys=' + encodeURIComponent(keys.join(','))),
      fetchBookData('https://www.googleapis.com/books/v1/volumes?maxResults=5&q=' + encodeURIComponent('isbn:' + isbn)),
    ]);

    const catalog = keys.map((key) => openLibrary?.[key]).find(Boolean) || null;
    const googleItems = google?.items || [];
    const exactGoogle = googleItems.find(({ volumeInfo }) =>
      volumeInfo?.industryIdentifiers?.some(({ identifier }) => normalizeISBN(identifier) === isbn)
    ) || googleItems[0] || null;
    const info = exactGoogle?.volumeInfo || null;

    if (!catalog && !info) return null;

    const title = info?.title || catalog?.title || '';
    const authors = (info?.authors?.length ? info.authors : (catalog?.authors || []).map((a) => a.name).filter(Boolean));
    const description = stripHtml(
      info?.description
      || (typeof catalog?.notes === 'string' ? catalog.notes : catalog?.notes?.value)
      || catalog?.excerpts?.[0]?.text
      || ''
    ).slice(0, 5000);
    const totalPages = Number(info?.pageCount || catalog?.number_of_pages || 0) || 0;
    const rawSubjects = [
      ...(info?.categories || []),
      ...((catalog?.subjects || []).map((s) => (typeof s === 'string' ? s : s.name)).filter(Boolean)),
    ];
    const genres = mapSubjectsToGenres(rawSubjects);

    const googleThumb = httpsCover(info?.imageLinks?.thumbnail || info?.imageLinks?.smallThumbnail).replace(/&edge=curl/gi, '');
    const googleCover = googleThumb ? googleThumb.replace(/zoom=\d/i, 'zoom=2') : '';
    const olCover = httpsCover(catalog?.cover?.large || catalog?.cover?.medium || catalog?.cover?.small);
    const cover = googleCover || olCover || '';

    return {
      isbn,
      title,
      authors,
      author: authors.join(', '),
      description,
      totalPages,
      format: 'print',
      genres,
      cover,
    };
  }

  async function searchBookCatalog(query) {
    const trimmed = String(query || '').trim();
    if (!trimmed) return [];
    const isbn = normalizeISBN(trimmed);
    if (isbn) {
      const exact = await lookupBookByISBN(isbn);
      return exact ? [exact] : [];
    }

    const q = encodeURIComponent(trimmed);
    const [google, openLibrary] = await Promise.all([
      fetchBookData('https://www.googleapis.com/books/v1/volumes?q=' + q + '&maxResults=8'),
      fetchBookData('https://openlibrary.org/search.json?q=' + q + '&limit=8&fields=title,author_name,cover_i,first_publish_year,isbn,number_of_pages_median,subject'),
    ]);

    const seen = new Set();
    const results = [];

    for (const item of (google?.items || [])) {
      const info = item.volumeInfo || {};
      if (!info.title) continue;
      const authors = Array.isArray(info.authors) ? info.authors.filter(Boolean) : [];
      const key = `${info.title.toLowerCase()}|${(authors[0] || '').toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const ids = info.industryIdentifiers || [];
      const foundIsbn = ids.map((x) => normalizeISBN(x.identifier)).find(Boolean) || '';
      const thumb = httpsCover(info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail).replace(/&edge=curl/gi, '');
      const cover = thumb ? thumb.replace(/zoom=\d/i, 'zoom=2') : '';
      results.push({
        isbn: foundIsbn,
        title: info.title,
        authors,
        author: authors.join(', '),
        year: info.publishedDate?.slice(0, 4) || '',
        description: stripHtml(info.description || '').slice(0, 5000),
        totalPages: Number(info.pageCount || 0) || 0,
        format: 'print',
        genres: mapSubjectsToGenres(info.categories || []),
        cover,
        thumb: thumb || cover,
      });
    }

    for (const doc of (openLibrary?.docs || [])) {
      if (!doc.title) continue;
      const authors = Array.isArray(doc.author_name) ? doc.author_name.filter(Boolean) : [];
      const key = `${doc.title.toLowerCase()}|${(authors[0] || '').toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const foundIsbn = (doc.isbn || []).map(normalizeISBN).find(Boolean) || '';
      const cover = Number.isInteger(doc.cover_i) ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg` : '';
      const thumb = Number.isInteger(doc.cover_i) ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg` : '';
      results.push({
        isbn: foundIsbn,
        title: doc.title,
        authors,
        author: authors.join(', '),
        year: doc.first_publish_year ? String(doc.first_publish_year) : '',
        description: '',
        totalPages: Number(doc.number_of_pages_median || 0) || 0,
        format: 'print',
        genres: mapSubjectsToGenres((doc.subject || []).slice(0, 20)),
        cover,
        thumb,
      });
    }

    return results.slice(0, 10);
  }

  window.WrapUp.searchMedia = searchMedia;
  window.WrapUp.searchBookCovers = async (read, { exactISBN = false } = {}) => {
    if (!exactISBN) return searchBooks([read.title, read.author].join(' '), { keepAlternates: true });
    const isbn = normalizeISBN(read.isbn);
    return isbn ? (await findExactBooks(read.isbn, isbn)).results : [];
  };
  window.WrapUp.loadImage = loadImage;
  window.WrapUp.lookupBookByISBN = lookupBookByISBN;
  window.WrapUp.searchBookCatalog = searchBookCatalog;
})();
