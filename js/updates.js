(function () {
  const current = document.querySelector('meta[name="monthly-reads-version"]').content;
  const notice = document.getElementById('appUpdateBtn');
  const interval = 60 * 60 * 1000;
  let lastCheck = 0;
  let checking = false;
  let availableVersion = '';

  async function checkForUpdate() {
    if (document.hidden || checking || Date.now() - lastCheck < interval) return;
    checking = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const url = new URL('index.html', location.href);
      url.searchParams.set('nocache', String(Date.now()));
      const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
      if (!response.ok || response.redirected) return;

      const html = await response.text();
      const version = /<meta name="monthly-reads-version" content="([a-f0-9]{16})"/.exec(html)?.[1];
      if (!version) return;

      lastCheck = Date.now();
      availableVersion = version === current ? '' : version;
      notice.hidden = !availableVersion;
    } catch {
      // Leave the editor usable offline and retry on the next check.
    } finally {
      clearTimeout(timeout);
      checking = false;
    }
  }

  notice.addEventListener('click', () => {
    const url = new URL(location.href);
    url.searchParams.set('release', availableVersion);
    url.searchParams.set('nocache', String(Date.now()));
    location.replace(url);
  });

  document.addEventListener('visibilitychange', checkForUpdate);
  window.addEventListener('online', checkForUpdate);
  setInterval(checkForUpdate, interval);
  checkForUpdate();
})();
