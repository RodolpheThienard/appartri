// Feedback page: turns the form into a prefilled GitHub issue (issue forms in .github/ISSUE_TEMPLATE).
// The extension opens this page with ?type=idea|bug&version=…&browser=…; nothing is sent from here,
// the user reviews and submits the issue on GitHub.
(() => {
  // Issues live on the extension's repository (this site only presents it).
  const REPO = 'https://github.com/RodolpheThienard/appartri';
  const params = new URLSearchParams(location.search);
  const form = document.getElementById('feedback-form');
  const clean = (value, max) => (value || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
  const version = clean(params.get('version'), 20).replace(/[^\w.\-]/g, '');
  const browser = clean(params.get('browser'), 40).replace(/[^\w. \-]/g, '');

  const setType = (type) => {
    const kind = type === 'bug' ? 'bug' : 'idea';
    form.elements.type.value = kind;
    for (const element of document.querySelectorAll('[data-i18n-type]')) element.hidden = element.dataset.i18nType !== kind;
    const placeholder = kind === 'bug' ? 'fbp.summaryBug' : 'fbp.summaryIdea';
    form.elements.title.dataset.i18nPlaceholder = placeholder;
    window.appartriI18n?.apply();
  };
  setType(params.get('type'));
  form.addEventListener('change', (event) => {
    if (event.target.name === 'type') setType(event.target.value);
  });

  // Version and browser, when opened from the extension.
  const context = [version && `Appartri ${version}`, browser].filter(Boolean).join(' · ');
  if (context) {
    document.getElementById('context').hidden = false;
    document.getElementById('context-text').textContent = context;
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const title = clean(form.elements.title.value, 120);
    const error = document.getElementById('error');
    error.hidden = Boolean(title);
    if (!title) {
      form.elements.title.focus();
      return;
    }
    const kind = form.elements.type.value;
    const url = new URL(`${REPO}/issues/new`);
    url.searchParams.set('template', kind === 'bug' ? 'bug.yml' : 'idea.yml');
    url.searchParams.set('title', title);
    url.searchParams.set('details', clean(form.elements.details.value, 2000));
    if (kind === 'bug' && form.elements.page.value) url.searchParams.set('page', clean(form.elements.page.value, 300));
    if (version) url.searchParams.set('version', version);
    if (browser) url.searchParams.set('browser', browser);
    location.href = url.href;
  });
})();
