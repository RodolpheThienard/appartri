// Released version of the extension. Pages carry it as written at the last release
// (scripts/release.mjs updates every `data-version` element), then refresh it from the
// repository: every push to main is a release, so its VERSION file is the latest one.
(() => {
  const targets = document.querySelectorAll('[data-version]');
  if (targets.length === 0) return;
  fetch('https://raw.githubusercontent.com/RodolpheThienard/appartri/main/VERSION', { cache: 'no-cache' })
    .then((response) => (response.ok ? response.text() : ''))
    .then((text) => {
      const version = text.trim();
      if (!/^\d+\.\d+\.\d+$/.test(version)) return;
      for (const element of targets) element.textContent = version;
    })
    .catch(() => {});
})();
