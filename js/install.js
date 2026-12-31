(function () {
  const banner = document.getElementById('installBanner');
  const message = document.getElementById('installMessage');
  const install = document.getElementById('installAppBtn');
  const standalone = window.matchMedia('(display-mode: standalone)');
  const appleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const showAppleHelp = appleMobile && typeof navigator.standalone === 'boolean';
  let promptEvent = null;
  let installed = false;
  let dismissed = false;
  try {
    dismissed = sessionStorage.getItem('monthly-reads-install-dismissed') === '1';
  } catch {
    // The banner still works if browser storage is blocked.
  }

  function render() {
    banner.hidden = installed || dismissed || standalone.matches || navigator.standalone === true
      || (!promptEvent && !showAppleHelp);
    install.hidden = !promptEvent;
    message.textContent = promptEvent
      ? 'Add Monthly Reads to your home screen.'
      : 'Tap Share, then Add to Home Screen to install Monthly Reads.';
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

  standalone.addEventListener('change', render);

  install.addEventListener('click', async () => {
    if (!promptEvent) return;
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
