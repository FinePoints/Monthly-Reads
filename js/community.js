(function () {
  window.WrapUp = window.WrapUp || {};

  const STORAGE_KEY = 'monthly_reads_community_v1';
  const MAX_BUDDY_PARTICIPANTS = 10;
  const REACTION_EMOJIS = ['🔥', '❤️', '😭', '🌶️'];

  const DEFAULT_DATA = { buddyReads: [], bookClubs: [], challenges: [], following: [], giveaways: [] };

  function element(tag, content, className) {
    const node = document.createElement(tag);
    node.textContent = content;
    if (className) node.className = className;
    return node;
  }

  function normalizeHandle(value) {
    const handle = String(value || '').trim().toLowerCase().replace(/^@/, '');
    return /^[a-z0-9_.-]{1,39}$/.test(handle) ? '@' + handle : '';
  }

  function loadData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_DATA);
      const parsed = JSON.parse(raw);
      return {
        buddyReads: Array.isArray(parsed.buddyReads) ? parsed.buddyReads : structuredClone(DEFAULT_DATA.buddyReads),
        bookClubs: Array.isArray(parsed.bookClubs) ? parsed.bookClubs : structuredClone(DEFAULT_DATA.bookClubs),
        challenges: Array.isArray(parsed.challenges) ? parsed.challenges : structuredClone(DEFAULT_DATA.challenges),
        following: Array.isArray(parsed.following) ? parsed.following : structuredClone(DEFAULT_DATA.following),
        giveaways: Array.isArray(parsed.giveaways) ? parsed.giveaways : structuredClone(DEFAULT_DATA.giveaways),
      };
    } catch {
      return structuredClone(DEFAULT_DATA);
    }
  }

  let data = loadData();
  let activeSubView = 'buddy';

  function saveData() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {}
  }

  function currentHandle() {
    const profile = window.WrapUp.account?.getProfile?.();
    return normalizeHandle(profile?.profile?.handle) || '@you';
  }

  function formatProgress(val, unit) {
    return unit === 'page' ? `p. ${val}` : `${val}%`;
  }

  function bindCommunity() {
    const container = document.getElementById('communityContent');
    const subTabs = [...document.querySelectorAll('[data-community-view]')];
    if (!container) return;

    function setSubView(view) {
      activeSubView = view;
      subTabs.forEach((btn) => {
        const active = btn.dataset.communityView === view;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      render();
    }

    subTabs.forEach((btn) => {
      btn.addEventListener('click', () => setSubView(btn.dataset.communityView));
    });

    function renderBuddyReads() {
      const wrap = document.createElement('div');
      wrap.className = 'community-stack';

      // Create Buddy Read form
      const form = document.createElement('form');
      form.className = 'community-card project-form';
      form.innerHTML = `
        <h3 class="community-card-title">Start a Buddy Read</h3>
        <div class="project-fields">
          <label>Book title <input name="bookTitle" required maxlength="200" placeholder="e.g. Lights Out" /></label>
          <label>Progress unit
            <select name="unit">
              <option value="percent">% percent</option>
              <option value="page">page</option>
            </select>
          </label>
        </div>
        <button type="submit" class="btn btn-primary btn-sm">Create Buddy Read (up to 10 readers)</button>
      `;
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const bookTitle = String(fd.get('bookTitle') || '').trim();
        const unit = fd.get('unit') === 'page' ? 'page' : 'percent';
        if (!bookTitle) return;
        data.buddyReads.unshift({
          id: 'br-' + Date.now(),
          bookTitle,
          unit,
          participants: [currentHandle()],
          myProgress: 0,
          comments: [],
        });
        saveData();
        render();
      });
      wrap.append(form);

      // Existing Buddy Reads
      data.buddyReads.forEach((br) => {
        const card = document.createElement('article');
        card.className = 'community-card';
        const me = currentHandle();
        const joined = br.participants.includes(me);
        const isFull = br.participants.length >= MAX_BUDDY_PARTICIPANTS;

        const head = document.createElement('div');
        head.className = 'community-card-head';
        const info = document.createElement('div');
        info.append(element('h3', br.bookTitle, 'community-card-title'),
          element('p', `${br.participants.length} / ${MAX_BUDDY_PARTICIPANTS} participants · ${br.participants.join(', ')}`, 'muted-hint'));
        head.append(info);
        const joinBtn = document.createElement('button');
        joinBtn.type = 'button';
        joinBtn.className = 'btn btn-secondary btn-sm';
        joinBtn.textContent = joined ? 'Leave' : isFull ? 'Full (10/10)' : 'Join';
        joinBtn.disabled = !joined && isFull;
        joinBtn.addEventListener('click', () => {
          if (joined) br.participants = br.participants.filter((p) => p !== me);
          else if (br.participants.length < MAX_BUDDY_PARTICIPANTS) br.participants.push(me);
          saveData();
          render();
        });
        head.append(joinBtn);
        card.append(head);

        // My Progress control (unlocks comments up to this point)
        const progRow = document.createElement('div');
        progRow.className = 'buddy-progress-row';
        const progLabel = document.createElement('label');
        progLabel.textContent = `Your progress (${br.unit === 'page' ? 'page' : '%'}): `;
        const progInput = document.createElement('input');
        progInput.type = 'number';
        progInput.min = '0';
        progInput.max = br.unit === 'page' ? '20000' : '100';
        progInput.value = String(br.myProgress || 0);
        progInput.addEventListener('change', () => {
          br.myProgress = Math.min(Number(progInput.max), Math.max(0, Math.round(Number(progInput.value) || 0)));
          saveData();
          render();
        });
        progLabel.append(progInput);
        progRow.append(progLabel);
        card.append(progRow);

        // Spoiler-locked inline comments
        const commentList = document.createElement('div');
        commentList.className = 'buddy-comments';
        br.comments.forEach((c) => {
          const locked = c.progress > (br.myProgress || 0);
          const item = document.createElement('div');
          item.className = 'buddy-comment' + (locked ? ' is-locked' : '');

          const meta = document.createElement('div');
          meta.className = 'buddy-comment-meta';
          meta.append(element('strong', c.author), element('span', `at ${formatProgress(c.progress, br.unit)}`));
          item.append(meta);

          if (locked) {
            const lockRow = document.createElement('div');
            lockRow.className = 'buddy-lock-row';
            const msg = document.createElement('span');
            msg.className = 'muted-hint';
            msg.textContent = `🔒 Spoiler locked until ${formatProgress(c.progress, br.unit)}`;
            lockRow.append(msg);
            item.append(lockRow);
          } else {
            const body = document.createElement('p');
            body.className = 'buddy-comment-text';
            body.textContent = c.text;
            item.append(body);

            // Likes & Emoji Reactions
            const reactBar = document.createElement('div');
            reactBar.className = 'reaction-bar';
            const likeBtn = document.createElement('button');
            likeBtn.type = 'button';
            likeBtn.className = 'pill' + (c.likedByMe ? ' active' : '');
            likeBtn.textContent = `♥ ${c.likes || 0}`;
            likeBtn.addEventListener('click', () => {
              c.likedByMe = !c.likedByMe;
              c.likes = Math.max(0, (c.likes || 0) + (c.likedByMe ? 1 : -1));
              saveData();
              render();
            });
            reactBar.append(likeBtn);

            REACTION_EMOJIS.forEach((emoji) => {
              const count = c.reactions?.[emoji] || 0;
              const selected = c.myReactions?.includes(emoji) || false;
              const rBtn = document.createElement('button');
              rBtn.type = 'button';
              rBtn.className = 'pill' + (selected ? ' active' : '');
              rBtn.setAttribute('aria-pressed', String(selected));
              rBtn.textContent = count > 0 ? `${emoji} ${count}` : emoji;
              rBtn.addEventListener('click', () => {
                c.reactions = c.reactions || {};
                const mine = new Set(c.myReactions || []);
                if (mine.has(emoji)) mine.delete(emoji);
                else mine.add(emoji);
                c.myReactions = [...mine];
                c.reactions[emoji] = Math.max(0, count + (selected ? -1 : 1));
                saveData();
                render();
              });
              reactBar.append(rBtn);
            });
            item.append(reactBar);
          }
          commentList.append(item);
        });
        card.append(commentList);

        // Add inline comment at current progress
        const addCommentForm = document.createElement('form');
        addCommentForm.className = 'search-bar';
        addCommentForm.innerHTML = `
          <input type="text" name="comment" required maxlength="500" placeholder="Add inline comment at ${formatProgress(br.myProgress || 0, br.unit)}…" />
          <button type="submit" class="btn btn-secondary btn-sm">Post</button>
        `;
        addCommentForm.addEventListener('submit', (e) => {
          e.preventDefault();
          const text = String(new FormData(addCommentForm).get('comment') || '').trim();
          if (!text) return;
          br.comments.push({
            id: 'c-' + Date.now(),
            author: currentHandle(),
            progress: br.myProgress || 0,
            text,
            likes: 0,
            likedByMe: false,
            reactions: {},
            createdAt: Date.now(),
          });
          saveData();
          render();
        });
        if (joined) card.append(addCommentForm);
        wrap.append(card);
      });

      return wrap;
    }

    function renderBookClubs() {
      const wrap = document.createElement('div');
      wrap.className = 'community-stack';

      const form = document.createElement('form');
      form.className = 'community-card project-form';
      form.innerHTML = `
        <h3 class="community-card-title">Create a Readalong / Book Club</h3>
        <div class="project-fields">
          <label>Club name <input name="name" required maxlength="100" placeholder="e.g. Midnight Readers" /></label>
          <label>Current book <input name="bookTitle" required maxlength="200" placeholder="Book title" /></label>
        </div>
        <label>Meeting schedule <input name="schedule" maxlength="120" placeholder="e.g. Sundays at 7 PM" /></label>
        <button type="submit" class="btn btn-primary btn-sm">Create Club</button>
      `;
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const name = String(fd.get('name') || '').trim();
        const bookTitle = String(fd.get('bookTitle') || '').trim();
        const schedule = String(fd.get('schedule') || '').trim();
        if (!name || !bookTitle) return;
        data.bookClubs.unshift({
          id: 'bc-' + Date.now(),
          name,
          bookTitle,
          schedule: schedule || 'Flexible schedule',
          checkpoints: [{ id: 'cp-' + Date.now(), label: 'Part 1', done: false }],
          poll: null,
        });
        saveData();
        render();
      });
      wrap.append(form);

      data.bookClubs.forEach((club) => {
        const card = document.createElement('article');
        card.className = 'community-card';
        card.append(element('h3', club.name, 'community-card-title'),
          element('p', `Reading ${club.bookTitle} · ${club.schedule}`, 'muted-hint'));

        // Chapter checkpoints
        const cpHead = document.createElement('span');
        cpHead.className = 'group-label';
        cpHead.textContent = 'Chapter checkpoints';
        card.append(cpHead);

        const cpList = document.createElement('div');
        cpList.className = 'checklist-stack';
        club.checkpoints.forEach((cp) => {
          const row = document.createElement('label');
          row.className = 'toggle-row';
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = Boolean(cp.done);
          cb.addEventListener('change', () => {
            cp.done = cb.checked;
            saveData();
          });
          row.append(cb, document.createTextNode(cp.label));
          cpList.append(row);
        });
        card.append(cpList);

        const addCpForm = document.createElement('form');
        addCpForm.className = 'search-bar';
        addCpForm.innerHTML = `
          <input type="text" name="cp" required maxlength="100" placeholder="Add checkpoint (e.g. Chapters 16–30)" />
          <button type="submit" class="btn btn-secondary btn-sm">+ Add</button>
        `;
        addCpForm.addEventListener('submit', (e) => {
          e.preventDefault();
          const label = String(new FormData(addCpForm).get('cp') || '').trim();
          if (!label) return;
          club.checkpoints.push({ id: 'cp-' + Date.now(), label, done: false });
          saveData();
          render();
        });
        card.append(addCpForm);

        // Poll
        if (club.poll) {
          const pollBox = document.createElement('div');
          pollBox.className = 'club-poll';
          const totalVotes = club.poll.options.reduce((sum, o) => sum + (o.votes || 0), 0);
          pollBox.append(element('span', club.poll.question, 'group-label'));
          club.poll.options.forEach((opt) => {
            const pct = totalVotes ? Math.round(((opt.votes || 0) / totalVotes) * 100) : 0;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'poll-option-btn' + (club.poll.votedOptionId === opt.id ? ' voted' : '');
            btn.append(element('span', opt.label), element('strong', `${opt.votes || 0} (${pct}%)`));
            btn.setAttribute('aria-pressed', String(club.poll.votedOptionId === opt.id));
            btn.addEventListener('click', () => {
              if (club.poll.votedOptionId === opt.id) return;
              if (club.poll.votedOptionId) {
                const prev = club.poll.options.find((o) => o.id === club.poll.votedOptionId);
                if (prev) prev.votes = Math.max(0, (prev.votes || 0) - 1);
              }
              opt.votes = (opt.votes || 0) + 1;
              club.poll.votedOptionId = opt.id;
              saveData();
              render();
            });
            pollBox.append(btn);
          });
          card.append(pollBox);
        } else {
          const pollForm = document.createElement('form');
          pollForm.className = 'project-form';
          pollForm.innerHTML = `
            <label>Poll question <input name="question" required maxlength="120" /></label>
            <label>Poll choices, one per line <textarea name="options" rows="2" required maxlength="800"></textarea></label>
            <button class="btn btn-secondary btn-sm" type="submit">Create Poll</button>
            <p class="muted-hint" role="status"></p>
          `;
          pollForm.addEventListener('submit', (event) => {
            event.preventDefault();
            const question = pollForm.elements.question.value.trim();
            const choices = [...new Set(pollForm.elements.options.value.split('\n').map((line) => line.trim()).filter(Boolean))];
            if (!question || choices.length < 2 || choices.length > 8) {
              pollForm.querySelector('[role="status"]').textContent = 'Enter a question with 2–8 distinct choices.';
              return;
            }
            club.poll = { question, votedOptionId: '', options: choices.map((label) => ({ id: crypto.randomUUID(), label, votes: 0 })) };
            saveData();
            render();
          });
          card.append(pollForm);
        }

        wrap.append(card);
      });

      return wrap;
    }

    function renderChallenges() {
      const wrap = document.createElement('div');
      wrap.className = 'community-stack';

      const form = document.createElement('form');
      form.className = 'community-card project-form';
      form.innerHTML = `
        <h3 class="community-card-title">Create a Reading Challenge</h3>
        <label>Challenge name <input name="title" required maxlength="120" placeholder="e.g. Summer Spice Bingo" /></label>
        <label>Prompts (one per line) <textarea name="prompts" rows="3" required placeholder="A book with a red cover\nAn enemies-to-lovers romance\nA debut author"></textarea></label>
        <button type="submit" class="btn btn-primary btn-sm">Create Challenge</button>
      `;
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const title = String(fd.get('title') || '').trim();
        const lines = String(fd.get('prompts') || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 30);
        if (!title || !lines.length) return;
        data.challenges.unshift({
          id: 'ch-' + Date.now(),
          title,
          prompts: lines.map((label, i) => ({ id: `p-${Date.now()}-${i}`, label, book: '', done: false })),
        });
        saveData();
        render();
      });
      wrap.append(form);

      data.challenges.forEach((ch) => {
        const doneCount = ch.prompts.filter((p) => p.done).length;
        const pct = ch.prompts.length ? Math.round((doneCount / ch.prompts.length) * 100) : 0;
        const card = document.createElement('article');
        card.className = 'community-card';
        card.innerHTML = `
          <div class="goal-meter-head">
            <h3 class="community-card-title"></h3>
            <strong>${doneCount} / ${ch.prompts.length}</strong>
          </div>
          <div class="goal-bar"><div class="goal-bar-fill" style="width:${pct}%"></div></div>
        `;
        card.querySelector('h3').textContent = ch.title;
        const list = document.createElement('div');
        list.className = 'checklist-stack';
        ch.prompts.forEach((p) => {
          const row = document.createElement('div');
          row.className = 'challenge-prompt-row';
          const lbl = document.createElement('label');
          lbl.className = 'toggle-row';
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = Boolean(p.done);
          cb.addEventListener('change', () => {
            p.done = cb.checked;
            saveData();
            render();
          });
          lbl.append(cb, document.createTextNode(p.label));
          const bookInput = document.createElement('input');
          bookInput.type = 'text';
          bookInput.placeholder = 'Book read for this prompt…';
          bookInput.value = p.book || '';
          bookInput.addEventListener('change', () => {
            p.book = bookInput.value.trim();
            if (p.book) p.done = true;
            saveData();
            render();
          });
          row.append(lbl, bookInput);
          list.append(row);
        });
        card.append(list);
        wrap.append(card);
      });

      return wrap;
    }

    function renderFollowsAndGiveaways() {
      const wrap = document.createElement('div');
      wrap.className = 'community-stack';

      // Follows card
      const followCard = document.createElement('article');
      followCard.className = 'community-card project-form';
      followCard.innerHTML = `<h3 class="community-card-title">Following (${data.following.length})</h3>`;
      const followForm = document.createElement('form');
      followForm.className = 'search-bar';
      followForm.innerHTML = `
        <input type="text" name="handle" required maxlength="40" placeholder="Follow a reader (@handle)…" />
        <button type="submit" class="btn btn-secondary btn-sm">Follow</button>
      `;
      followForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const h = normalizeHandle(new FormData(followForm).get('handle'));
        if (!h) {
          followForm.elements.handle.setCustomValidity('Use letters, numbers, periods, underscores, or hyphens.');
          followForm.elements.handle.reportValidity();
          return;
        }
        if (!data.following.includes(h)) data.following.unshift(h);
        saveData();
        render();
      });
      followForm.elements.handle.addEventListener('input', () => followForm.elements.handle.setCustomValidity(''));
      followCard.append(followForm);

      const chipRow = document.createElement('div');
      chipRow.className = 'chip-grid';
      data.following.forEach((handle) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pill active';
        btn.textContent = `${handle} ×`;
        btn.title = `Unfollow ${handle}`;
        btn.addEventListener('click', () => {
          data.following = data.following.filter((f) => f !== handle);
          saveData();
          render();
        });
        chipRow.append(btn);
      });
      followCard.append(chipRow);
      wrap.append(followCard);

      // Giveaways
      const gwHead = document.createElement('h3');
      gwHead.className = 'community-card-title';
      gwHead.textContent = 'Book Giveaways';
      wrap.append(gwHead);

      const giveawayForm = document.createElement('form');
      giveawayForm.className = 'community-card project-form';
      giveawayForm.innerHTML = `
        <label>Book title <input name="title" required maxlength="200" /></label>
        <div class="project-fields">
          <label>Format <input name="format" required maxlength="60" /></label>
          <label>Copies <input name="copies" type="number" required min="1" max="100" value="1" /></label>
        </div>
        <label>Closing date <input name="closesOn" type="date" required /></label>
        <label>Private note <input name="note" maxlength="200" /></label>
        <button type="submit" class="btn btn-secondary btn-sm">Track a Giveaway</button>
      `;
      giveawayForm.addEventListener('submit', (event) => {
        event.preventDefault();
        const fields = new FormData(giveawayForm);
        const bookTitle = String(fields.get('title')).trim();
        const format = String(fields.get('format')).trim();
        if (!bookTitle || !format) return;
        data.giveaways.unshift({
          id: crypto.randomUUID(), bookTitle, format, copies: Number(fields.get('copies')),
          closesOn: String(fields.get('closesOn')), note: String(fields.get('note')).trim(),
          entered: false, entries: 0,
        });
        saveData();
        render();
      });
      wrap.append(giveawayForm);

      data.giveaways.forEach((gw) => {
        const card = document.createElement('article');
        card.className = 'community-card';
        const head = document.createElement('div');
        head.className = 'community-card-head';
        const info = document.createElement('div');
        info.append(element('h3', gw.bookTitle, 'community-card-title'),
          element('p', `${gw.format} · ${gw.copies} copies · Closes ${gw.closesOn}`, 'muted-hint'),
          element('p', `${gw.note ? gw.note + ' · ' : ''}${gw.entries} entries`, 'muted-hint'));
        head.append(info);
        const enterBtn = document.createElement('button');
        enterBtn.type = 'button';
        enterBtn.className = gw.entered ? 'btn btn-secondary btn-sm' : 'btn btn-primary btn-sm';
        const closed = gw.closesOn < window.WrapUp.localDay();
        enterBtn.disabled = closed;
        enterBtn.textContent = closed ? 'Closed' : gw.entered ? 'Entered ✓' : 'Mark Entered';
        enterBtn.addEventListener('click', () => {
          gw.entered = !gw.entered;
          gw.entries = Math.max(0, (gw.entries || 0) + (gw.entered ? 1 : -1));
          saveData();
          render();
        });
        head.append(enterBtn);
        card.append(head);
        wrap.append(card);
      });

      return wrap;
    }

    let sessionUid;
    window.addEventListener('monthly-reads-account-changed', () => {
      const uid = window.WrapUp.account.getUser()?.uid;
      if (activeSubView === 'shared' && uid !== sessionUid) render();
    });

    function render() {
      document.getElementById('communityStorage').hidden = activeSubView === 'shared';
      if (activeSubView === 'shared') {
        const session = window.WrapUp.account.groupSession();
        sessionUid = session?.uid;
        window.WrapUp.renderSharedGroups(container, session, currentHandle);
        return;
      }
      if (activeSubView === 'clubs') container.replaceChildren(renderBookClubs());
      else if (activeSubView === 'challenges') container.replaceChildren(renderChallenges());
      else if (activeSubView === 'giveaways') container.replaceChildren(renderFollowsAndGiveaways());
      else container.replaceChildren(renderBuddyReads());
    }

    render();
  }

  window.WrapUp.bindCommunity = bindCommunity;
})();
