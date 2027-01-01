(function () {
  function renderSharedGroups(container, session, currentHandle) {
    const root = document.createElement('div');
    root.className = 'community-stack shared-groups';
    container.replaceChildren(root);
    if (!session) {
      root.innerHTML = `
        <div class="community-card project-form">
          <h3 class="community-card-title">Read with friends</h3>
          <p class="muted-hint">Sign in to start a buddy read, host a book club, or join with an invite code.</p>
          <button type="button" class="btn btn-primary">Sign In</button>
        </div>`;
      root.querySelector('button').onclick = () => document.getElementById('libraryAccountBtn').click();
      return;
    }

    const { uid, db, api } = session;
    const groups = api.collection(db, 'readingGroups');
    const current = () => root.isConnected && window.WrapUp.account.getUser()?.uid === uid;
    root.innerHTML = `
      <div class="community-card project-form">
        <form class="search-bar">
          <input aria-label="Invite code" name="code" required placeholder="Invite code" autocapitalize="none" spellcheck="false" />
          <button class="btn btn-primary btn-sm">Join Group</button>
        </form>
        <details>
          <summary>Start a shared group</summary>
          <form class="project-form">
            <label>Group type
              <select name="kind"><option value="buddy">Buddy read · up to 10</option><option value="club">Book club · up to 50</option></select>
            </label>
            <label>Book title <input name="title" required maxlength="200" /></label>
            <label>Track progress by
              <select name="unit"><option value="percent">Percentage</option><option value="page">Page</option></select>
            </label>
            <label hidden>Club name <input name="clubName" maxlength="100" /></label>
            <label hidden>Meeting schedule <input name="schedule" maxlength="120" placeholder="Sunday at 7 PM Eastern" /></label>
            <button class="btn btn-primary btn-sm">Create Shared Group</button>
          </form>
        </details>
        <p class="muted-hint">Anyone signed in with the code can join. Members can see your progress and the handle you post under. Comments unlock as you read.</p>
      </div>
      <div class="community-card-head">
        <h3 class="community-card-title">My groups</h3>
        <button type="button" class="btn btn-secondary btn-sm">Refresh Groups</button>
      </div>
      <p class="muted-hint" role="status"></p>
      <div class="community-stack"></div>`;
    const [join, create] = root.querySelectorAll('form');
    const status = root.querySelector('[role="status"]');
    const list = root.lastElementChild;
    const refresh = root.querySelector('.community-card-head button');
    let revision = 0;

    function failure(error) {
      if (error.code === 'permission-denied') return 'Access denied. Check the code and group capacity. Shared Groups also requires updated Firestore rules.';
      if (error.code === 'not-found') return 'Group unavailable. Check the invite code.';
      return 'Could not reach the group. Check your connection and refresh.';
    }

    async function run(button, message, action) {
      if (!current() || button.disabled) return;
      button.disabled = true;
      message.textContent = 'Connecting…';
      try {
        await action();
      } catch (error) {
        message.textContent = failure(error);
      } finally {
        button.disabled = false;
      }
    }

    function renderGroup(snapshot) {
      const group = snapshot.data();
      const ref = snapshot.ref;
      const position = group.progress[uid] || 0;
      const unit = { page: 'Page', percent: 'Percent', chapter: 'Chapter' }[group.unit];
      const point = (value) => group.unit === 'percent' ? value + '%' : unit + ' ' + value;
      const card = document.createElement('article');
      card.className = 'community-card project-form';
      card.innerHTML = `
        <h3 class="community-card-title"></h3>
        <p class="muted-hint"></p>
        <details>
          <summary>Invite readers</summary>
          <div class="search-bar">
            <input aria-label="Group invite code" readonly />
            <button type="button" class="btn btn-secondary btn-sm">Copy Code</button>
          </div>
        </details>
        <form class="search-bar">
          <label></label>
          <button class="btn btn-secondary btn-sm">Update Progress</button>
        </form>
        <div class="buddy-comments"></div>
        <form class="search-bar">
          <input aria-label="Group comment" name="comment" maxlength="500" required />
          <button class="btn btn-primary btn-sm">Post</button>
        </form>
        <p class="muted-hint" role="status"></p>
        <div class="library-actions">
          <button type="button" class="btn btn-secondary btn-sm">Refresh Comments</button>
          <button type="button" class="btn btn-ghost btn-sm">Leave Group</button>
        </div>`;
      card.querySelector('h3').textContent = group.name || group.title;
      card.querySelector('p').textContent = [
        group.name && group.title, group.schedule, group.members.length + (group.members.length === 1 ? ' reader' : ' readers'),
      ].filter(Boolean).join(' · ');
      const code = card.querySelector('details input');
      code.value = snapshot.id;
      const message = card.querySelector('[role="status"]');
      card.querySelector('details button').onclick = async () => {
        try {
          await navigator.clipboard.writeText(code.value);
          message.textContent = 'Invite code copied.';
        } catch {
          code.select();
          message.textContent = 'Copy the selected code to invite someone.';
        }
      };
      const [progress, post] = card.querySelectorAll('form');
      const label = progress.querySelector('label');
      label.textContent = 'Your ' + unit.toLowerCase();
      const input = document.createElement('input');
      input.type = 'number';
      input.required = true;
      input.min = 0;
      input.max = group.unit === 'percent' ? 100 : 20000;
      input.value = position;
      label.append(input);
      const comments = card.querySelector('.buddy-comments');
      const [reload, leave] = card.querySelectorAll('.library-actions button');
      const path = new api.FieldPath('progress', uid);
      const thread = api.collection(ref, 'comments');
      let commentRequest = 0;
      let saved = position;

      async function loadComments() {
        const request = ++commentRequest;
        const unlocked = api.query(thread, api.where('position', '<=', saved), api.orderBy('position', 'desc'));
        const results = await api.getDocsFromServer(unlocked);
        if (request !== commentRequest || !current() || !card.isConnected) return;
        const entries = results.docs.map((doc) => ({ ...doc.data(), ref: doc.ref }));
        entries.sort((a, b) => b.position - a.position || b.createdAt.toMillis() - a.createdAt.toMillis());
        comments.replaceChildren(...entries.map((entry) => {
          const row = document.createElement('div');
          row.className = 'buddy-comment';
          const byline = document.createElement('strong');
          byline.textContent = (entry.uid === uid ? 'You' : entry.author) + ' · ' + point(entry.position);
          const body = document.createElement('p');
          body.textContent = entry.text;
          row.append(byline, body);
          if (entry.uid === uid) {
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'btn btn-ghost btn-sm';
            remove.textContent = 'Delete Comment';
            remove.onclick = () => run(remove, message, async () => {
              await api.deleteDoc(entry.ref);
              await loadComments();
            });
            row.append(remove);
          }
          return row;
        }));
        message.textContent = entries.length ? '' : 'No comments unlocked yet.';
      }
      function updatePoint() {
        post.elements.comment.placeholder = 'Comment at ' + point(saved);
      }
      updatePoint();
      reload.onclick = () => run(reload, message, loadComments);
      progress.onsubmit = (event) => {
        event.preventDefault();
        const value = input.valueAsNumber;
        run(progress.querySelector('button'), message, async () => {
          await api.updateDoc(ref, path, value);
          saved = value;
          updatePoint();
          comments.replaceChildren();
          await loadComments();
          message.textContent = 'Progress saved at ' + point(value) + '.';
        });
      };
      post.onsubmit = (event) => {
        event.preventDefault();
        const text = post.elements.comment.value.trim();
        if (!text) return;
        run(post.querySelector('button'), message, async () => {
          const handle = currentHandle();
          await api.addDoc(thread, { uid, author: handle === '@you' ? 'Reader' : handle,
            position: saved, text, createdAt: api.serverTimestamp() });
          if (post.elements.comment.value.trim() === text) post.reset();
          await loadComments();
        });
      };
      leave.onclick = () => {
        if (!confirm('Leave this group? You’ll need its invite code to rejoin. Your comments will remain.')) return;
        run(leave, message, async () => {
          await api.updateDoc(ref, 'members', api.arrayRemove(uid), path, api.deleteField());
          card.remove();
          await loadGroups();
        });
      };
      run(reload, message, loadComments);
      return card;
    }

    async function loadGroups() {
      const request = ++revision;
      const result = await api.getDocsFromServer(api.query(groups, api.where('members', 'array-contains', uid)));
      if (!current() || request !== revision) return;
      list.replaceChildren(...result.docs.map(renderGroup));
      status.textContent = result.empty ? 'Join with an invite code or start a shared group.' : '';
    }
    refresh.onclick = () => run(refresh, status, loadGroups);
    create.elements.kind.onchange = () => {
      const club = create.elements.kind.value === 'club';
      create.elements.unit.parentElement.hidden = club;
      create.elements.clubName.parentElement.hidden = !club;
      create.elements.clubName.required = club;
      create.elements.schedule.parentElement.hidden = !club;
    };
    create.onsubmit = (event) => {
      event.preventDefault();
      const fields = new FormData(create);
      const club = fields.get('kind') === 'club';
      const title = fields.get('title').trim();
      const name = club ? fields.get('clubName').trim() : '';
      if (!title || (club && !name)) return;
      run(create.querySelector('button'), status, async () => {
        const ref = api.doc(groups, crypto.randomUUID().replaceAll('-', ''));
        await api.setDoc(ref, { title, name, kind: fields.get('kind'), unit: club ? 'chapter' : fields.get('unit'),
          schedule: club ? fields.get('schedule').trim() : '', members: [uid], progress: {} });
        create.reset();
        create.elements.kind.onchange();
        create.closest('details').open = false;
        await loadGroups();
      });
    };
    join.onsubmit = (event) => {
      event.preventDefault();
      const code = join.elements.code.value.trim().toLowerCase();
      if (!/^[a-f0-9]{32}$/.test(code)) {
        status.textContent = 'Paste the 32-character code from Invite readers.';
        return;
      }
      run(join.querySelector('button'), status, async () => {
        await api.updateDoc(api.doc(groups, code), { members: api.arrayUnion(uid) });
        join.reset();
        await loadGroups();
      });
    };
    refresh.click();
  }
  window.WrapUp.renderSharedGroups = renderSharedGroups;
})();
