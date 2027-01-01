(function () {
  const banner = document.getElementById('installBanner');
  const message = document.getElementById('installMessage');
  const install = document.getElementById('installAppBtn');
  const appleMenu = document.getElementById('appleInstallMenuBtn');
  const appleDialog = document.getElementById('appleInstallDialog');
  const standalone = window.matchMedia('(display-mode: standalone)');
  const appleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let promptEvent = null;
  let installed = false;
  let dismissed = false;
  try {
    dismissed = sessionStorage.getItem('monthly-reads-install-dismissed') === '1';
  } catch {
    // The banner still works if browser storage is blocked.
  }

  function render() {
    const homeScreen = installed || standalone.matches || navigator.standalone === true;
    appleMenu.hidden = !appleMobile || homeScreen;
    banner.hidden = homeScreen || dismissed || (!promptEvent && !appleMobile);
    install.hidden = !promptEvent && !appleMobile;
    install.textContent = promptEvent ? 'Install' : 'How to Install';
    message.textContent = 'Add Monthly Reads to your home screen.';
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    promptEvent = event;
    render();
  });

  window.addEventListener('appinstalled', () => {
    installed = true;
    promptEvent = null;
    render();
  });

  if (standalone.addEventListener) standalone.addEventListener('change', render);
  else standalone.addListener(render);

  function showAppleInstructions() {
    if (!appleDialog.open) appleDialog.showModal();
  }

  appleMenu.addEventListener('click', showAppleInstructions);

  install.addEventListener('click', async () => {
    if (!promptEvent) {
      if (appleMobile) showAppleInstructions();
      return;
    }
    const event = promptEvent;
    promptEvent = null;
    install.disabled = true;
    try {
      await event.prompt();
      const { outcome } = await event.userChoice;
      installed = outcome === 'accepted' || installed;
    } catch {
      // A consumed or unavailable prompt cannot be retried.
    } finally {
      install.disabled = false;
      render();
    }
  });

  document.getElementById('dismissInstallBtn').addEventListener('click', () => {
    dismissed = true;
    try {
      sessionStorage.setItem('monthly-reads-install-dismissed', '1');
    } catch {
      // Keep the banner dismissed for the current page.
    }
    render();
  });

  render();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
  }
})();
