(function () {
  window.WrapUp = window.WrapUp || {};

  const STORAGE_KEY = 'monthly_reads_community_v1';
  const MAX_BUDDY_PARTICIPANTS = 10;
  const REACTION_EMOJIS = ['🔥', '❤️', '😭', '🌶️'];

  const DEFAULT_DATA = {
    buddyReads: [
      {
        id: 'br-sample-1',
        bookTitle: 'Fourth Wing',
        unit: 'percent',
        participants: ['@you', '@sarahreads'],
        myProgress: 25,
        comments: [
          {
            id: 'c-1',
            author: '@sarahreads',
            progress: 20,
            text: 'The parapet scene had my heart racing the entire time!',
            likes: 2,
            likedByMe: false,
            reactions: { '🔥': 2, '❤️': 1 },
            createdAt: Date.now() - 86400000,
          },
          {
            id: 'c-2',
            author: '@sarahreads',
            progress: 65,
            text: 'Wait until you see what happens at Threshing — absolute perfection!',
            likes: 1,
            likedByMe: false,
            reactions: { '😭': 1 },
            createdAt: Date.now() - 43200000,
          },
        ],
      },
    ],
    bookClubs: [
      {
        id: 'bc-sample-1',
        name: 'After Dark Book Club',
        bookTitle: 'A Court of Mist and Fury',
        schedule: 'Fridays · 8:00 PM',
        checkpoints: [
          { id: 'cp-1', label: 'Chapters 1–15', done: true },
          { id: 'cp-2', label: 'Chapters 16–35', done: false },
          { id: 'cp-3', label: 'Chapters 36–End', done: false },
        ],
        poll: {
          question: 'Next month’s club pick?',
          options: [
            { id: 'opt-1', label: 'Iron Flame', votes: 4 },
            { id: 'opt-2', label: 'Haunting Adeline', votes: 3 },
            { id: 'opt-3', label: 'Lights Out', votes: 5 },
          ],
          votedOptionId: '',
        },
      },
    ],
    challenges: [
      {
        id: 'ch-sample-1',
        title: '2027 After Dark Challenge',
        prompts: [
          { id: 'p-1', label: 'A dark romance with a morally gray MMC', book: '', done: false },
          { id: 'p-2', label: 'A book over 500 pages', book: '', done: false },
          { id: 'p-3', label: 'An audiobook listen', book: '', done: false },
          { id: 'p-4', label: 'A 5-star reread', book: '', done: false },
        ],
      },
    ],
    following: ['@sarahreads', '@momreadsspice'],
    giveaways: [
      {
        id: 'gw-sample-1',
        bookTitle: 'Signed Special Edition: Onyx Storm',
        format: 'Print (Hardcover)',
        copies: 3,
        closesOn: '2027-02-14',
        note: 'US & Canada · Open to all members',
        entered: false,
        entries: 42,
      },
    ],
  };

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
  const revealedComments = new Set();

  function saveData() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {}
  }

  function currentHandle() {
    const profile = window.WrapUp.account?.getProfile?.();
    if (profile?.profile?.handle) return profile.profile.handle;
    if (profile?.profile?.displayName) return '@' + profile.profile.displayName.toLowerCase().replace(/[^a-z0-9]+/g, '');
    return '@you';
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
        head.innerHTML = `
          <div>
            <h3 class="community-card-title">${br.bookTitle}</h3>
            <p class="muted-hint">${br.participants.length} / ${MAX_BUDDY_PARTICIPANTS} participants · ${br.participants.join(', ')}</p>
          </div>
        `;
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
          br.myProgress = Math.max(0, Math.round(Number(progInput.value) || 0));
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
          const locked = c.progress > (br.myProgress || 0) && !revealedComments.has(c.id);
          const item = document.createElement('div');
          item.className = 'buddy-comment' + (locked ? ' is-locked' : '');

          const meta = document.createElement('div');
          meta.className = 'buddy-comment-meta';
          meta.innerHTML = `<strong>${c.author}</strong> <span>at ${formatProgress(c.progress, br.unit)}</span>`;
          item.append(meta);

          if (locked) {
            const lockRow = document.createElement('div');
            lockRow.className = 'buddy-lock-row';
            const msg = document.createElement('span');
            msg.className = 'muted-hint';
            msg.textContent = `🔒 Spoiler locked until ${formatProgress(c.progress, br.unit)}`;
            const revealBtn = document.createElement('button');
            revealBtn.type = 'button';
            revealBtn.className = 'btn btn-ghost btn-sm';
            revealBtn.textContent = 'Reveal';
            revealBtn.addEventListener('click', () => {
              revealedComments.add(c.id);
              render();
            });
            lockRow.append(msg, revealBtn);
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
              const rBtn = document.createElement('button');
              rBtn.type = 'button';
              rBtn.className = 'pill' + (count > 0 ? ' active' : '');
              rBtn.textContent = count > 0 ? `${emoji} ${count}` : emoji;
              rBtn.addEventListener('click', () => {
                c.reactions = c.reactions || {};
                c.reactions[emoji] = (c.reactions[emoji] || 0) + 1;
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
        card.append(addCommentForm);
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
        card.innerHTML = `
          <h3 class="community-card-title">${club.name}</h3>
          <p class="muted-hint">Reading <strong>${club.bookTitle}</strong> · 📅 ${club.schedule}</p>
        `;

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
          pollBox.innerHTML = `<span class="group-label">Club poll: ${club.poll.question}</span>`;
          club.poll.options.forEach((opt) => {
            const pct = totalVotes ? Math.round(((opt.votes || 0) / totalVotes) * 100) : 0;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'poll-option-btn' + (club.poll.votedOptionId === opt.id ? ' voted' : '');
            btn.innerHTML = `<span>${opt.label}</span><strong>${opt.votes || 0} (${pct}%)</strong>`;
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
            <h3 class="community-card-title">${ch.title}</h3>
            <strong>${doneCount} / ${ch.prompts.length}</strong>
          </div>
          <div class="goal-bar"><div class="goal-bar-fill" style="width:${pct}%"></div></div>
        `;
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
        let h = String(new FormData(followForm).get('handle') || '').trim();
        if (!h) return;
        if (!h.startsWith('@')) h = '@' + h;
        if (!data.following.includes(h)) data.following.unshift(h);
        saveData();
        render();
      });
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

      data.giveaways.forEach((gw) => {
        const card = document.createElement('article');
        card.className = 'community-card';
        const head = document.createElement('div');
        head.className = 'community-card-head';
        head.innerHTML = `
          <div>
            <h3 class="community-card-title">${gw.bookTitle}</h3>
            <p class="muted-hint">${gw.format} · ${gw.copies} copies · Closes ${gw.closesOn}</p>
            <p class="muted-hint">${gw.note} · ${gw.entries} entries</p>
          </div>
        `;
        const enterBtn = document.createElement('button');
        enterBtn.type = 'button';
        enterBtn.className = gw.entered ? 'btn btn-secondary btn-sm' : 'btn btn-primary btn-sm';
        enterBtn.textContent = gw.entered ? 'Entered ✓' : 'Enter Giveaway';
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

    function render() {
      if (activeSubView === 'clubs') container.replaceChildren(renderBookClubs());
      else if (activeSubView === 'challenges') container.replaceChildren(renderChallenges());
      else if (activeSubView === 'giveaways') container.replaceChildren(renderFollowsAndGiveaways());
      else container.replaceChildren(renderBuddyReads());
    }

    render();
  }

  window.WrapUp.bindCommunity = bindCommunity;
})();
