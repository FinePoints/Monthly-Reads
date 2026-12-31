(function () {
  function parseCsv(source) {
    const text = source.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    let closed = false;

    function endField() {
      row.push(field);
      field = '';
      closed = false;
    }

    for (let i = 0; i < text.length; i++) {
      const character = text[i];
      if (quoted) {
        if (character !== '"') field += character;
        else if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else if (character === ',' || character === '\n' || character === '\r') {
        endField();
        if (character !== ',') {
          if (row.some((value) => value.trim())) rows.push(row);
          row = [];
          if (character === '\r' && text[i + 1] === '\n') i++;
        }
      } else if (character === '"' && !field && !closed) {
        quoted = true;
      } else if (!closed) {
        field += character;
      } else if (character !== ' ' && character !== '\t') {
        throw new Error('Invalid CSV field');
      }
    }
    if (quoted) throw new Error('Unclosed CSV field');
    endField();
    if (row.some((value) => value.trim())) rows.push(row);
    return rows;
  }

  function dateFrom(value) {
    const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|[T ])/.exec(value.trim());
    if (!match) return '';
    const date = [match[1], match[2].padStart(2, '0'), match[3].padStart(2, '0')].join('-');
    const parsed = new Date(date + 'T12:00:00Z');
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : '';
  }

  function isbnFrom(value) {
    const isbn = value.replace(/[="\s-]/g, '').toUpperCase();
    return /^(?:\d{13}|\d{9}[\dX])$/.test(isbn) ? isbn : '';
  }

  function parseReadingHistory(text) {
    const [header, ...rows] = parseCsv(text);
    const names = header?.map((column) => column.trim().toLowerCase());
    const goodreads = names?.includes('exclusive shelf') && names.includes('author');
    const storygraph = names?.includes('read status') && (names.includes('authors') || names.includes('author'));
    if (!names?.includes('title') || (!goodreads && !storygraph)) {
      throw new Error('Unrecognized reading history');
    }
    const indexes = new Map(names.map((name, index) => [name, index]));
    const books = [];
    let skipped = 0;
    for (const row of rows) {
      if (row.length > names.length) throw new Error('Too many CSV columns');
      const get = (...columns) => {
        for (const key of columns) {
          const value = row[indexes.get(key)]?.trim();
          if (value) return value;
        }
        return '';
      };
      const status = get('exclusive shelf', 'read status').toLowerCase().replace(/[_\s]+/g, '-');
      const tags = get('bookshelves', 'tags').toLowerCase().split(',').map((tag) => tag.trim().replace(/[_\s]+/g, '-'));
      const dnf = ['did-not-finish', 'did-not-finished', 'dnf', 'abandoned', 'not-finished'].some((value) =>
        value === status || tags.includes(value));
      const title = get('title');
      if (!title || (!dnf && status !== 'read' && status !== 'finished')) {
        skipped++;
        continue;
      }
      const savedAt = Date.now();
      const finishedOn = dateFrom(get('last date read', 'date read'));
      const isbn = isbnFrom(get('isbn13')) || isbnFrom(get('isbn/uid')) || isbnFrom(get('isbn'));
      const rating = Number(get('my rating', 'star rating'));
      books.push({
        title,
        author: get('authors', 'author'),
        image: isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false` : '',
        rating: Number.isFinite(rating) && rating >= 0 && rating <= 5 ? rating : 0,
        spice: 0,
        finishedOn,
        dateUnknown: !finishedOn,
        readingStatus: dnf ? 'dnf' : 'finished',
        savedAt,
      });
    }
    return { books, skipped, provider: goodreads ? 'Goodreads' : 'StoryGraph' };
  }

  window.WrapUp = window.WrapUp || {};
  window.WrapUp.parseReadingHistory = parseReadingHistory;
})();
