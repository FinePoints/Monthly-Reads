(function () {
  window.WrapUp = window.WrapUp || {};

  const FIREBASE_VERSION = '11.6.0';
  const MAX_CLOUD_IMAGE_CHARS = 500000;

  let firebaseModules = null;
  let auth = null;
  let db = null;
  let currentUser = null;
  let syncInFlight = false;
  let libraryBridge = null;
  let lastSyncedAt = null;
  let authMode = 'signin'; // 'signin' | 'signup'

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
    window.dispatchEvent(new CustomEvent('monthly-reads-account-changed', {
      detail: { email: currentUser?.email || null, synced: Boolean(lastSyncedAt) },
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
    updateAccountUI();

    if (isConfigured()) {
      ensureFirebase()
        .then((ready) => {
          if (!ready) return;
          firebaseModules.authMod.onAuthStateChanged(auth, (user) => {
            const changed = currentUser?.uid !== user?.uid;
            currentUser = user || null;
            if (!currentUser) lastSyncedAt = null;
            updateAccountUI();
            if (currentUser && changed) {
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
    syncRead: syncReadToCloud,
    syncReads: syncReadsToCloud,
    deleteRead: deleteReadFromCloud,
    syncAll: syncAllLibrary,
  };
})();
