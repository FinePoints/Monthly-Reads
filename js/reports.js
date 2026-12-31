(function () {
  function addText(parent, tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  }

  function drawYear(canvas, year, reads, readMonth) {
    const months = Array(12).fill(0);
    const series = new Map();
    let topRead;
    let rereads = 0;
    for (const read of reads) {
      months[Number(readMonth(read).slice(5)) - 1]++;
      if (read.reread) rereads++;
      if (read.rating && (!topRead || read.rating > topRead.rating)) topRead = read;
      if (read.series) {
        const key = read.series.toLocaleLowerCase();
        const entry = series.get(key) || { name: read.series, count: 0 };
        entry.count++;
        series.set(key, entry);
      }
    }
    const peak = Math.max(...months);
    const monthName = new Intl.DateTimeFormat(undefined, { month: 'long' })
      .format(new Date(2000, months.indexOf(peak), 1));
    const favoriteSeries = [...series.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))[0];
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 1080, 1350);
    gradient.addColorStop(0, '#59172e');
    gradient.addColorStop(1, '#170a12');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#a65872';
    ctx.lineWidth = 2;
    ctx.strokeRect(38, 38, 1004, 1274);

    function text(value, x, y, size, color = '#fff0ea', serif = false, maxWidth = 920) {
      ctx.font = `${serif ? 'bold' : '600'} ${size}px ${serif ? 'Georgia, serif' : 'system-ui, sans-serif'}`;
      ctx.fillStyle = color;
      let display = String(value);
      while (display.length > 1 && ctx.measureText(display).width > maxWidth) {
        display = display.replace(/.…?$/u, '') + '…';
      }
      ctx.fillText(display, x, y, maxWidth);
    }

    text('MONTHLY READS', 90, 128, 25, '#ffacb9');
    text(year + ' in Reading', 86, 236, 88, '#fff0ea', true);
    text(reads.length, 85, 368, 103, '#ffacb9', true);
    text(reads.length === 1 ? 'BOOK FINISHED' : 'BOOKS FINISHED', 92, 414, 24);

    ctx.strokeStyle = '#a65872';
    ctx.beginPath();
    ctx.moveTo(90, 714);
    ctx.lineTo(990, 714);
    ctx.stroke();
    for (const [month, count] of months.entries()) {
      const x = 92 + month * 75;
      const bar = Math.round(count / Math.max(peak, 1) * 175);
      ctx.fillStyle = count === peak && peak ? '#ffacb9' : '#a84768';
      if (bar) ctx.fillRect(x, 714 - bar, 47, bar);
      if (count) text(count, x + 4, 701 - bar, 20);
      const shortName = new Intl.DateTimeFormat(undefined, { month: 'short' })
        .format(new Date(2000, month, 1)).replace(/\.$/, '');
      text(shortName, x, 749, 20, '#e5b4c2', false, 70);
    }

    const stats = [
      ['BUSIEST MONTH', peak ? monthName + ' · ' + peak : '—'],
      ['TOP-RATED READ', topRead ? topRead.title + ' · ' + topRead.rating + '/5' : '—'],
      ['MOST-READ SERIES', favoriteSeries ? favoriteSeries.name + ' · ' + favoriteSeries.count : '—'],
      ['WOULD REREAD', rereads + (rereads === 1 ? ' pick' : ' picks')],
    ];
    for (const [index, [label, value]] of stats.entries()) {
      const y = 836 + index * 109;
      text(label, 92, y, 20, '#ffacb9');
      text(value, 92, y + 48, 39, '#fff0ea', true);
    }
    canvas.setAttribute('aria-label', year + ': ' + reads.length + ' finished. '
      + stats.map(([label, value]) => label.toLowerCase() + ': ' + value).join('. '));
  }

  function bindReports({ getData, readMonth, imageMonth }) {
    const journal = document.getElementById('journalDialog');
    const journalMonth = document.getElementById('journalMonth');
    const journalImage = document.getElementById('journalImage');
    const notesToggle = document.getElementById('journalNotes');
    const printRoot = document.getElementById('journalPrint');
    const printButton = document.getElementById('printJournalBtn');
    const journalStatus = document.getElementById('journalStatus');
    const yearDialog = document.getElementById('yearDialog');
    const yearPicker = document.getElementById('recapYear');
    const yearCanvas = document.getElementById('yearCanvas');
    const yearStatus = document.getElementById('yearStatus');
    const shareButton = document.getElementById('shareYearBtn');
    const download = document.getElementById('downloadYearBtn');
    let journalData;
    let yearData;
    let yearFile;
    let yearRevision = 0;
    let printUrl;

    function releasePrint() {
      document.body.classList.remove('printing-journal');
      printRoot.replaceChildren();
      if (printUrl) URL.revokeObjectURL(printUrl);
      printUrl = '';
    }
    window.addEventListener('afterprint', releasePrint);
    journal.addEventListener('close', releasePrint);

    function updateJournal() {
      const month = journalMonth.value;
      const images = journalData.images.filter((image) => imageMonth(image) === month);
      journalImage.replaceChildren(...images.map((image) => new Option(image.title, image.id)),
        new Option(images.length ? 'No image' : 'No saved image this month', ''));
      journalImage.disabled = !images.length;
      printButton.disabled = !month;
      journalStatus.textContent = month ? '' : 'Add a finish date to a book or save a wrap-up before making a journal.';
    }

    document.getElementById('openJournalBtn').addEventListener('click', async () => {
      try {
        journalData = await getData();
        const months = [...new Set([...journalData.reads.map(readMonth).filter(Boolean), ...journalData.images.map(imageMonth)])].sort().reverse();
        journalMonth.replaceChildren(...months.map((month) => new Option(window.WrapUp.monthLabel(month), month)));
        if (months.includes(journalData.month)) journalMonth.value = journalData.month;
        notesToggle.checked = false;
        updateJournal();
        journal.showModal();
      } catch {
        journalStatus.textContent = 'Could not load your reading journal.';
        printButton.disabled = true;
        if (!journal.open) journal.showModal();
      }
    });
    journalMonth.addEventListener('change', updateJournal);
    document.getElementById('closeJournalBtn').addEventListener('click', () => journal.close());

    printButton.addEventListener('click', async () => {
      if (!journalMonth.value) return;
      releasePrint();
      printButton.disabled = true;
      try {
        const month = journalMonth.value;
        const reads = journalData.reads.filter((read) => readMonth(read) === month);
        addText(printRoot, 'h1', window.WrapUp.monthLabel(month) + ' Reading Journal');
        addText(printRoot, 'p', reads.length + (reads.length === 1 ? ' finished read' : ' finished reads'));
        const wrapUp = journalData.images.find((image) => String(image.id) === journalImage.value);
        if (wrapUp) {
          const image = document.createElement('img');
          printUrl = URL.createObjectURL(wrapUp.image);
          image.src = printUrl;
          image.alt = wrapUp.title;
          printRoot.append(image);
          await image.decode();
        }

        addText(printRoot, 'h2', 'Finished Books');
        const list = document.createElement('ol');
        printRoot.append(list);
        for (const read of reads) {
          const details = [read.author, read.rating && 'Stars ' + read.rating + '/5', read.spice && 'Spice ' + read.spice + '/5'].filter(Boolean);
          addText(list, 'li', read.title + (details.length ? ' · ' + details.join(' · ') : ''));
        }
        if (!reads.length) addText(printRoot, 'p', 'No finished books recorded for this month.');
        if (notesToggle.checked) {
          const withNotes = reads.filter((read) => read.notes?.trim());
          if (withNotes.length) {
            const page = document.createElement('section');
            page.className = 'journal-notes';
            printRoot.append(page);
            addText(page, 'h2', 'Private Notes');
            for (const read of withNotes) {
              addText(page, 'h3', read.title);
              addText(page, 'p', read.notes);
            }
          }
        }
        if (!journal.open) return;
        document.body.classList.add('printing-journal');
        window.print();
      } catch {
        releasePrint();
        journalStatus.textContent = 'Could not prepare the print view. Try again without the wrap-up image.';
      } finally {
        printButton.disabled = !journalMonth.value;
      }
    });

    async function updateYear() {
      const revision = ++yearRevision;
      yearFile = null;
      shareButton.hidden = true;
      download.disabled = true;
      const year = yearPicker.value;
      yearCanvas.hidden = !year;
      yearStatus.textContent = year ? '' : 'Add a finish date to a book to start your year recap.';
      if (!year) return;
      drawYear(yearCanvas, year, yearData.reads.filter((read) => readMonth(read).startsWith(year + '-')), readMonth);
      const blob = await new Promise((resolve) => yearCanvas.toBlob(resolve, 'image/png'));
      if (revision !== yearRevision) return;
      if (!blob) {
        yearStatus.textContent = 'Could not create a recap image.';
        return;
      }
      yearFile = new File([blob], 'monthly-reads-' + year + '-in-reading.png', { type: 'image/png' });
      download.disabled = false;
      shareButton.hidden = !(navigator.share && navigator.canShare?.({ files: [yearFile] }));
    }

    document.getElementById('openYearBtn').addEventListener('click', async () => {
      try {
        yearData = await getData();
        const years = [...new Set(yearData.reads.map((read) => readMonth(read).slice(0, 4)).filter(Boolean))].sort().reverse();
        yearPicker.replaceChildren(...years.map((year) => new Option(year, year)));
        if (years.includes(yearData.month.slice(0, 4))) yearPicker.value = yearData.month.slice(0, 4);
        yearDialog.showModal();
        await updateYear();
      } catch {
        yearStatus.textContent = 'Could not load your year recap.';
        download.disabled = true;
        shareButton.hidden = true;
        if (!yearDialog.open) yearDialog.showModal();
      }
    });
    yearPicker.addEventListener('change', updateYear);
    document.getElementById('closeYearBtn').addEventListener('click', () => yearDialog.close());
    download.addEventListener('click', () => {
      if (!yearFile) return;
      const url = URL.createObjectURL(yearFile);
      const link = document.createElement('a');
      link.href = url;
      link.download = yearFile.name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    });
    shareButton.addEventListener('click', async () => {
      if (!yearFile) return;
      try {
        await navigator.share({ files: [yearFile], title: 'Year in Reading' });
      } catch (error) {
        if (error.name !== 'AbortError') yearStatus.textContent = 'Sharing failed. You can download the PNG instead.';
      }
    });
  }

  window.WrapUp = window.WrapUp || {};
  window.WrapUp.bindReports = bindReports;
})();
