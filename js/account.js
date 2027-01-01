(function () {
  window.WrapUp = window.WrapUp || {};

  const FIREBASE_VERSION = '11.6.0';
  const MAX_CLOUD_IMAGE_CHARS = 500000;
  const PROFILE_CACHE_PREFIX = 'monthly_reads_user_profile_v1_';

  const DEFAULT_USER_DOC = {
    tier: 'free',
    profile: {
      displayName: '',
      handle: '',
      bio: '',
      yearlyGoal: 0,
    },
    preferences: {
      genres: [],
      moods: [],
      pacing: 'mix',
      avoidTopics: [],
      avoidCustom: '',
    },
    privacy: {
      visibility: 'private',
      showRatings: true,
      showSpice: false,
      hideNotes: true,
    },
    goals: {
      year: new Date().getFullYear(),
      booksTarget: 0,
      pagesTarget: 0,
      hoursTarget: 0,
    },
    streak: {
      enabled: false,
      days: [],
      longest: 0,
    },
  };

  let firebaseModules = null;
  let auth = null;
  let db = null;
  let currentUser = null;
  let currentUserDoc = structuredClone(DEFAULT_USER_DOC);
  let syncInFlight = false;
  let libraryBridge = null;
  let lastSyncedAt = null;
  let authMode = 'signin'; // 'signin' | 'signup'
  let activeAccountTab = 'profile';

  function isConfigured() {
    const cfg = window.WrapUp.firebaseConfig;
    return Boolean(cfg && cfg.apiKey && cfg.authDomain && cfg.projectId);
  }

  async function ensureFirebase() {
    if (!isConfigured()) return false;
    if (auth && db) return true;

    const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
    const [appMod, authMod, fsMod] = await Promise.all([
      import(`${base}/firebase-app.js`),
      import(`${base}/firebase-auth.js`),
      import(`${base}/firebase-firestore.js`),
    ]);
    firebaseModules = { appMod, authMod, fsMod };
    const app = appMod.getApps().length
      ? appMod.getApps()[0]
      : appMod.initializeApp(window.WrapUp.firebaseConfig);
    auth = authMod.getAuth(app);
    db = fsMod.getFirestore(app);
    return true;
  }

  function friendlyAuthError(err) {
    const code = err?.code || '';
    const map = {
      'auth/invalid-email': 'Please enter a valid email address.',
      'auth/user-not-found': 'No account found with that email.',
      'auth/wrong-password': 'Incorrect password. Try again or reset it.',
      'auth/invalid-credential': 'Incorrect email or password.',
      'auth/email-already-in-use': 'An account with that email already exists. Try signing in.',
      'auth/weak-password': 'Password must be at least 6 characters.',
      'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.',
      'auth/network-request-failed': 'Network error. Check your internet connection.',
      'auth/operation-not-allowed': 'Email/Password sign-in is not enabled in Firebase Authentication.',
    };
    return map[code] || err?.message || 'Authentication failed. Please try again.';
  }

  async function compressDataUrlForCloud(dataUrl) {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/') || dataUrl.length <= MAX_CLOUD_IMAGE_CHARS) {
      return dataUrl;
    }
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = dataUrl;
      });
      const maxW = 420;
      const scale = Math.min(1, maxW / Math.max(1, img.naturalWidth));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const compressed = canvas.toDataURL('image/jpeg', 0.8);
      return compressed.length <= MAX_CLOUD_IMAGE_CHARS ? compressed : '';
    } catch {
      return '';
    }
  }

  async function serializeReadForCloud(read) {
    const clean = {};
    for (const [key, value] of Object.entries(read)) {
      if (value !== undefined) clean[key] = value;
    }
    if (clean.image) {
      clean.image = await compressDataUrlForCloud(clean.image);
    }
    clean.updatedAt = clean.updatedAt || clean.savedAt || Date.now();
    return clean;
  }

  function normalizeUserDoc(raw = {}) {
    const tier = raw.tier === 'plus' ? 'plus' : 'free';
    const profile = raw.profile || {};
    const prefs = raw.preferences || {};
    const privacy = raw.privacy || {};
    const goals = raw.goals || {};
    const streak = raw.streak || {};
    const yearlyGoal = Number.isInteger(profile.yearlyGoal) && profile.yearlyGoal >= 0 && profile.yearlyGoal <= 999
      ? profile.yearlyGoal : 0;
    const booksTarget = Number.isInteger(goals.booksTarget) && goals.booksTarget >= 0 && goals.booksTarget <= 999
      ? goals.booksTarget : yearlyGoal;
    return {
      email: typeof raw.email === 'string' ? raw.email : (currentUser?.email || ''),
      tier,
      profile: {
        displayName: typeof profile.displayName === 'string' ? profile.displayName.slice(0, 80) : '',
        handle: typeof profile.handle === 'string' ? profile.handle.slice(0, 40) : '',
        bio: typeof profile.bio === 'string' ? profile.bio.slice(0, 300) : '',
        yearlyGoal: booksTarget,
      },
      preferences: {
        genres: Array.isArray(prefs.genres) ? prefs.genres.filter((v) => typeof v === 'string').slice(0, 30) : [],
        moods: Array.isArray(prefs.moods) ? prefs.moods.filter((v) => typeof v === 'string').slice(0, 30) : [],
        pacing: ['mix', 'slow', 'medium', 'fast'].includes(prefs.pacing) ? prefs.pacing : 'mix',
        avoidTopics: Array.isArray(prefs.avoidTopics) ? prefs.avoidTopics.filter((v) => typeof v === 'string').slice(0, 30) : [],
        avoidCustom: typeof prefs.avoidCustom === 'string' ? prefs.avoidCustom.slice(0, 300) : '',
      },
      privacy: {
        visibility: ['private', 'friends', 'public'].includes(privacy.visibility) ? privacy.visibility : 'private',
        showRatings: privacy.showRatings !== undefined ? Boolean(privacy.showRatings) : true,
        showSpice: Boolean(privacy.showSpice),
        hideNotes: privacy.hideNotes !== undefined ? Boolean(privacy.hideNotes) : true,
      },
      goals: {
        year: Number.isInteger(goals.year) && goals.year >= 2000 && goals.year <= 2100 ? goals.year : new Date().getFullYear(),
        booksTarget,
        pagesTarget: Number.isInteger(goals.pagesTarget) && goals.pagesTarget >= 0 && goals.pagesTarget <= 500000 ? goals.pagesTarget : 0,
        hoursTarget: Number.isInteger(goals.hoursTarget) && goals.hoursTarget >= 0 && goals.hoursTarget <= 10000 ? goals.hoursTarget : 0,
      },
      streak: {
        enabled: Boolean(streak.enabled),
        days: Array.isArray(streak.days)
          ? [...new Set(streak.days.filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort().reverse().slice(0, 1000)
          : [],
        longest: Number.isInteger(streak.longest) && streak.longest >= 0 && streak.longest <= 10000 ? streak.longest : 0,
      },
      createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
      updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now(),
    };
  }

  function loadCachedProfile(uid) {
    try {
      const raw = localStorage.getItem(PROFILE_CACHE_PREFIX + uid);
      return raw ? normalizeUserDoc(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  }

  function saveCachedProfile(uid, docData) {
    try {
      localStorage.setItem(PROFILE_CACHE_PREFIX + uid, JSON.stringify(docData));
    } catch {}
  }

  function syncProfileFormFromDoc() {
    const docData = currentUserDoc || DEFAULT_USER_DOC;
    const tierBadge = document.getElementById('accountTierBadge');
    if (tierBadge) {
      tierBadge.hidden = !currentUser;
      const isPlus = docData.tier === 'plus';
      tierBadge.textContent = isPlus ? '✦ Plus' : 'Free';
      tierBadge.classList.toggle('is-plus', isPlus);
    }

    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    };
    const setChecked = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.checked = Boolean(val);
    };

    setVal('profileDisplayName', docData.profile.displayName || '');
    setVal('profileHandle', docData.profile.handle || '');
    setVal('profileBio', docData.profile.bio || '');
    setVal('profileYearlyGoal', docData.profile.yearlyGoal ? String(docData.profile.yearlyGoal) : '');

    setVal('surveyPacing', docData.preferences.pacing || 'mix');
    setVal('surveyAvoidCustom', docData.preferences.avoidCustom || '');

    for (const group of ['genres', 'moods', 'avoidTopics']) {
      const selected = new Set(docData.preferences[group] || []);
      document.querySelectorAll(`[data-survey-group="${group}"] [data-chip]`).forEach((btn) => {
        const active = selected.has(btn.dataset.chip);
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
    }

    setVal('privacyVisibility', docData.privacy.visibility || 'private');
    setChecked('privacyShowRatings', docData.privacy.showRatings);
    setChecked('privacyShowSpice', docData.privacy.showSpice);
    setChecked('privacyHideNotes', docData.privacy.hideNotes);
  }

  function readProfileFormIntoDoc() {
    const getVal = (id) => (document.getElementById(id)?.value || '').trim();
    const getChecked = (id) => Boolean(document.getElementById(id)?.checked);
    const getChips = (group) =>
      Array.from(document.querySelectorAll(`[data-survey-group="${group}"] [data-chip].active`))
        .map((btn) => btn.dataset.chip);

    let handle = getVal('profileHandle');
    if (handle && !handle.startsWith('@')) handle = '@' + handle;
    const goalNum = Math.max(0, Math.min(999, Math.round(Number(getVal('profileYearlyGoal')) || 0)));

    return normalizeUserDoc({
      ...currentUserDoc,
      email: currentUser?.email || currentUserDoc.email || '',
      tier: currentUserDoc.tier || 'free',
      profile: {
        displayName: getVal('profileDisplayName'),
        handle,
        bio: getVal('profileBio'),
        yearlyGoal: goalNum,
      },
      preferences: {
        genres: getChips('genres'),
        moods: getChips('moods'),
        pacing: getVal('surveyPacing') || 'mix',
        avoidTopics: getChips('avoidTopics'),
        avoidCustom: getVal('surveyAvoidCustom'),
      },
      privacy: {
        visibility: getVal('privacyVisibility') || 'private',
        showRatings: getChecked('privacyShowRatings'),
        showSpice: getChecked('privacyShowSpice'),
        hideNotes: getChecked('privacyHideNotes'),
      },
      updatedAt: Date.now(),
    });
  }

  async function loadUserProfile() {
    if (!currentUser) {
      currentUserDoc = structuredClone(DEFAULT_USER_DOC);
      syncProfileFormFromDoc();
      return;
    }

    const cached = loadCachedProfile(currentUser.uid);
    if (cached) {
      currentUserDoc = cached;
      syncProfileFormFromDoc();
    }

    if (!db || !firebaseModules) return;
    try {
      const { doc, getDoc, setDoc } = firebaseModules.fsMod;
      const ref = doc(db, 'users', currentUser.uid);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        currentUserDoc = normalizeUserDoc({ ...snap.data(), email: currentUser.email });
      } else {
        currentUserDoc = normalizeUserDoc({
          ...DEFAULT_USER_DOC,
          email: currentUser.email || '',
          tier: 'free',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
        await setDoc(ref, currentUserDoc);
      }
      saveCachedProfile(currentUser.uid, currentUserDoc);
      syncProfileFormFromDoc();
      window.dispatchEvent(new CustomEvent('monthly-reads-profile-changed', {
        detail: structuredClone(currentUserDoc),
      }));
    } catch (err) {
      console.warn('Could not load user profile from Firestore:', err);
    }
  }

  async function saveGoalsAndStreak(goals, streak) {
    currentUserDoc = normalizeUserDoc({
      ...currentUserDoc,
      profile: { ...currentUserDoc.profile, yearlyGoal: goals.booksTarget ?? currentUserDoc.profile.yearlyGoal },
      goals,
      streak,
      updatedAt: Date.now(),
    });
    if (currentUser) {
      saveCachedProfile(currentUser.uid, currentUserDoc);
      syncProfileFormFromDoc();
      try {
        await ensureFirebase();
        const { doc, setDoc } = firebaseModules.fsMod;
        await setDoc(doc(db, 'users', currentUser.uid), currentUserDoc, { merge: true });
      } catch (err) {
        console.warn('Goals/streak cloud sync failed:', err);
      }
    }
  }

  async function saveUserProfile() {
    const profileStatus = document.getElementById('accountProfileStatus');
    const saveBtn = document.getElementById('saveProfileBtn');
    if (!currentUser) return;

    currentUserDoc = readProfileFormIntoDoc();
    saveCachedProfile(currentUser.uid, currentUserDoc);
    syncProfileFormFromDoc();

    if (saveBtn) saveBtn.disabled = true;
    if (profileStatus) profileStatus.textContent = 'Saving…';

    try {
      await ensureFirebase();
      const { doc, setDoc } = firebaseModules.fsMod;
      const ref = doc(db, 'users', currentUser.uid);
      await setDoc(ref, currentUserDoc, { merge: true });
      if (profileStatus) profileStatus.textContent = 'Profile & preferences saved.';
      window.dispatchEvent(new CustomEvent('monthly-reads-profile-changed', {
        detail: structuredClone(currentUserDoc),
      }));
    } catch (err) {
      console.warn('Profile save failed:', err);
      if (profileStatus) {
        profileStatus.textContent = err?.code === 'permission-denied'
          ? 'Saved locally. Publish the updated firestore.rules to sync your profile.'
          : 'Saved on this device. Will sync when online.';
      }
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  function updateAccountUI(statusMessage) {
    const topBtn = document.getElementById('accountBtn');
    const libBtn = document.getElementById('libraryAccountBtn');
    const mobileBtn = document.getElementById('mobileAccountMenuBtn');
    const setupNotice = document.getElementById('accountSetupNotice');
    const signedOutView = document.getElementById('accountSignedOut');
    const signedInView = document.getElementById('accountSignedIn');
    const emailDisplay = document.getElementById('accountUserEmail');
    const syncStatusEl = document.getElementById('accountSyncStatus');
    const authStatusEl = document.getElementById('accountAuthStatus');

    const configured = isConfigured();
    for (const btn of [topBtn, libBtn]) {
      if (!btn) continue;
      btn.textContent = currentUser ? 'Account' : 'Sign In';
      btn.title = currentUser ? `Signed in as ${currentUser.email}` : 'Sign in to sync your books';
      btn.classList.toggle('is-signed-in', Boolean(currentUser));
    }
    if (mobileBtn) {
      mobileBtn.textContent = currentUser ? `Account (${currentUser.email})` : 'Sign In / Create Account';
    }

    if (setupNotice) setupNotice.hidden = configured;
    if (signedOutView) signedOutView.hidden = !configured || Boolean(currentUser);
    if (signedInView) signedInView.hidden = !configured || !currentUser;

    if (emailDisplay && currentUser) {
      emailDisplay.textContent = currentUser.email || 'Signed in';
    }
    if (syncStatusEl) {
      if (statusMessage) {
        syncStatusEl.textContent = statusMessage;
      } else if (syncInFlight) {
        syncStatusEl.textContent = 'Syncing your library…';
      } else if (lastSyncedAt) {
        syncStatusEl.textContent = `Synced at ${new Date(lastSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
      } else if (currentUser) {
        syncStatusEl.textContent = 'Connected to your account.';
      }
    }
    if (authStatusEl && statusMessage && !currentUser) {
      authStatusEl.textContent = statusMessage;
    }

    // Update library storage hint if visible
    syncProfileFormFromDoc();
    window.dispatchEvent(new CustomEvent('monthly-reads-account-changed', {
      detail: { email: currentUser?.email || null, synced: Boolean(lastSyncedAt), tier: currentUserDoc?.tier || 'free' },
    }));
  }

  async function syncReadToCloud(read) {
    if (!currentUser || !db || !firebaseModules || !read?.id) return;
    try {
      const { doc, setDoc } = firebaseModules.fsMod;
      const payload = await serializeReadForCloud(read);
      await setDoc(doc(db, 'users', currentUser.uid, 'reads', read.id), payload, { merge: true });
      lastSyncedAt = Date.now();
      updateAccountUI();
    } catch (err) {
      console.warn('Cloud sync failed for read:', err);
    }
  }

  async function syncReadsToCloud(reads) {
    if (!currentUser || !db || !firebaseModules || !Array.isArray(reads) || !reads.length) return;
    try {
      const { doc, writeBatch } = firebaseModules.fsMod;
      // Firestore batches support up to 500 writes
      for (let i = 0; i < reads.length; i += 400) {
        const chunk = reads.slice(i, i + 400);
        const batch = writeBatch(db);
        for (const read of chunk) {
          if (!read?.id) continue;
          const payload = await serializeReadForCloud(read);
          batch.set(doc(db, 'users', currentUser.uid, 'reads', read.id), payload, { merge: true });
        }
        await batch.commit();
      }
      lastSyncedAt = Date.now();
      updateAccountUI();
    } catch (err) {
      console.warn('Cloud batch sync failed:', err);
    }
  }

  async function deleteReadFromCloud(id) {
    if (!currentUser || !db || !firebaseModules || !id) return;
    try {
      const { doc, deleteDoc } = firebaseModules.fsMod;
      await deleteDoc(doc(db, 'users', currentUser.uid, 'reads', id));
      lastSyncedAt = Date.now();
      updateAccountUI();
    } catch (err) {
      console.warn('Cloud delete failed:', err);
    }
  }

  async function syncAllLibrary() {
    if (!currentUser || !db || !firebaseModules || !libraryBridge || syncInFlight) return;
    syncInFlight = true;
    updateAccountUI('Syncing your books…');

    try {
      const { collection, getDocs } = firebaseModules.fsMod;
      const snap = await getDocs(collection(db, 'users', currentUser.uid, 'reads'));
      const cloudReads = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data();
        if (data && data.id) cloudReads.push(data);
      });

      const { toUpload, importedCount, updatedCount } = await libraryBridge.mergeCloudReads(cloudReads);
      if (toUpload.length) {
        await syncReadsToCloud(toUpload);
      }

      lastSyncedAt = Date.now();
      const parts = [];
      if (importedCount) parts.push(`${importedCount} downloaded`);
      if (updatedCount) parts.push(`${updatedCount} updated`);
      if (toUpload.length) parts.push(`${toUpload.length} uploaded`);
      const summary = parts.length
        ? `Synced (${parts.join(', ')}).`
        : 'Your library is up to date.';
      syncInFlight = false;
      updateAccountUI(summary);
    } catch (err) {
      console.warn('Full library sync failed:', err);
      syncInFlight = false;
      const msg = err?.code === 'permission-denied'
        ? 'Firestore permission denied. Check your Firestore security rules.'
        : 'Could not sync right now. Your books are still saved on this device.';
      updateAccountUI(msg);
    }
  }

  function bindAccount(bridge) {
    libraryBridge = bridge;

    const dialog = document.getElementById('accountDialog');
    const topBtn = document.getElementById('accountBtn');
    const libBtn = document.getElementById('libraryAccountBtn');
    const mobileBtn = document.getElementById('mobileAccountMenuBtn');
    const closeBtn = document.getElementById('closeAccountBtn');
    const modeButtons = document.querySelectorAll('[data-auth-mode]');
    const authForm = document.getElementById('accountAuthForm');
    const emailInput = document.getElementById('accountEmail');
    const passwordInput = document.getElementById('accountPassword');
    const submitBtn = document.getElementById('accountSubmitBtn');
    const forgotBtn = document.getElementById('forgotPasswordBtn');
    const authStatus = document.getElementById('accountAuthStatus');
    const syncNowBtn = document.getElementById('syncNowBtn');
    const signOutBtn = document.getElementById('signOutBtn');
    const accountTabButtons = document.querySelectorAll('[data-account-tab]');
    const profileForm = document.getElementById('accountProfileForm');

    function setAccountTab(tab) {
      activeAccountTab = tab;
      accountTabButtons.forEach((btn) => {
        const active = btn.dataset.accountTab === tab;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      document.querySelectorAll('.account-section').forEach((sec) => {
        sec.hidden = sec.id !== `accountTab-${tab}`;
      });
    }

    accountTabButtons.forEach((btn) => {
      btn.addEventListener('click', () => setAccountTab(btn.dataset.accountTab));
    });

    document.querySelectorAll('[data-survey-group] [data-chip]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const active = !chip.classList.contains('active');
        chip.classList.toggle('active', active);
        chip.setAttribute('aria-pressed', String(active));
      });
    });

    if (profileForm) {
      profileForm.addEventListener('submit', (e) => {
        e.preventDefault();
        saveUserProfile();
      });
    }

    function setAuthMode(mode) {
      authMode = mode;
      modeButtons.forEach((btn) => {
        const active = btn.dataset.authMode === mode;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      if (submitBtn) {
        submitBtn.textContent = mode === 'signup' ? 'Create Account' : 'Sign In';
      }
      if (passwordInput) {
        passwordInput.autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
      }
      if (forgotBtn) forgotBtn.hidden = mode === 'signup';
      if (authStatus) authStatus.textContent = '';
    }

    function openDialog() {
      if (!dialog) return;
      updateAccountUI();
      if (!dialog.open) dialog.showModal();
    }

    if (topBtn) topBtn.addEventListener('click', openDialog);
    if (libBtn) libBtn.addEventListener('click', openDialog);
    if (mobileBtn) mobileBtn.addEventListener('click', openDialog);
    if (closeBtn) closeBtn.addEventListener('click', () => dialog?.close());

    modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => setAuthMode(btn.dataset.authMode));
    });

    if (authForm) {
      authForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!isConfigured()) return;
        const email = emailInput.value.trim();
        const password = passwordInput.value;
        if (!email || !password) return;

        submitBtn.disabled = true;
        authStatus.textContent = authMode === 'signup' ? 'Creating account…' : 'Signing in…';
        try {
          await ensureFirebase();
          const { signInWithEmailAndPassword, createUserWithEmailAndPassword } = firebaseModules.authMod;
          if (authMode === 'signup') {
            await createUserWithEmailAndPassword(auth, email, password);
          } else {
            await signInWithEmailAndPassword(auth, email, password);
          }
          authForm.reset();
          authStatus.textContent = '';
        } catch (err) {
          authStatus.textContent = friendlyAuthError(err);
        } finally {
          submitBtn.disabled = false;
        }
      });
    }

    if (forgotBtn) {
      forgotBtn.addEventListener('click', async () => {
        const email = emailInput.value.trim();
        if (!email) {
          authStatus.textContent = 'Enter your email above first, then click Forgot password.';
          emailInput.focus();
          return;
        }
        forgotBtn.disabled = true;
        try {
          await ensureFirebase();
          await firebaseModules.authMod.sendPasswordResetEmail(auth, email);
          authStatus.textContent = 'Password reset email sent. Check your inbox.';
        } catch (err) {
          authStatus.textContent = friendlyAuthError(err);
        } finally {
          forgotBtn.disabled = false;
        }
      });
    }

    if (syncNowBtn) {
      syncNowBtn.addEventListener('click', () => syncAllLibrary());
    }

    if (signOutBtn) {
      signOutBtn.addEventListener('click', async () => {
        if (!auth || !firebaseModules) return;
        signOutBtn.disabled = true;
        try {
          await firebaseModules.authMod.signOut(auth);
          lastSyncedAt = null;
          updateAccountUI('Signed out. Your books remain saved on this device.');
        } catch {
          updateAccountUI('Could not sign out. Try again.');
        } finally {
          signOutBtn.disabled = false;
        }
      });
    }

    setAuthMode('signin');
    setAccountTab(activeAccountTab);
    updateAccountUI();

    if (isConfigured()) {
      ensureFirebase()
        .then((ready) => {
          if (!ready) return;
          firebaseModules.authMod.onAuthStateChanged(auth, (user) => {
            const changed = currentUser?.uid !== user?.uid;
            currentUser = user || null;
            if (!currentUser) {
              lastSyncedAt = null;
              currentUserDoc = structuredClone(DEFAULT_USER_DOC);
            }
            updateAccountUI();
            if (currentUser && changed) {
              loadUserProfile();
              syncAllLibrary();
            }
          });
        })
        .catch((err) => {
          console.warn('Firebase initialization skipped (offline or invalid config):', err);
        });
    }
  }

  window.WrapUp.account = {
    bind: bindAccount,
    isConfigured,
    getUser: () => currentUser,
    getProfile: () => structuredClone(currentUserDoc),
    getTier: () => currentUserDoc?.tier || 'free',
    saveGoalsAndStreak,
    syncRead: syncReadToCloud,
    syncReads: syncReadsToCloud,
    deleteRead: deleteReadFromCloud,
    syncAll: syncAllLibrary,
  };
})();
