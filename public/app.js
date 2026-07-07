const form = document.querySelector('#bundle-form');
const urlInput = document.querySelector('#url-input');
const submitButton = document.querySelector('#submit-button');
const message = document.querySelector('#message');
const resultPanel = document.querySelector('#result-panel');
const bundleLink = document.querySelector('#bundle-link');
const copyButton = document.querySelector('#copy-button');
const htmlList = document.querySelector('#html-list');
const cssList = document.querySelector('#css-list');
const jsList = document.querySelector('#js-list');
const htmlCount = document.querySelector('#html-count');
const cssCount = document.querySelector('#css-count');
const jsCount = document.querySelector('#js-count');
const warningText = document.querySelector('#warning-text');

let currentPrimaryUrl = '';

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const normalizedUrl = normalizeUrl(urlInput.value);
  if (!normalizedUrl) {
    showMessage('Enter a valid website URL, such as https://example.com.', 'error');
    return;
  }

  setLoading(true);
  showMessage('Generating bundle...', '');
  hideResult();

  try {
    const response = await fetch('/api/bundle', {
      method: 'POST',
      headers: {
        'content-type': 'application/json'
      },
      body: JSON.stringify({ url: normalizedUrl })
    });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(payload.error || 'The website could not be bundled.');
    }

    showResult(payload);
    showMessage('Bundle generated.', 'success');
  } catch (error) {
    showMessage(error.message || 'The website could not be bundled.', 'error');
  } finally {
    setLoading(false);
  }
});

copyButton.addEventListener('click', async () => {
  if (!currentPrimaryUrl) {
    return;
  }

  try {
    await navigator.clipboard.writeText(currentPrimaryUrl);
    copyButton.textContent = 'Copied';
    setTimeout(() => {
      copyButton.textContent = 'Copy';
    }, 1600);
  } catch {
    showMessage('Copy failed. Select the generated URL manually.', 'error');
  }
});

function normalizeUrl(value) {
  const trimmedValue = value.trim();

  if (!trimmedValue) {
    return null;
  }

  try {
    return new URL(trimmedValue).href;
  } catch {
    try {
      return new URL(`https://${trimmedValue}`).href;
    } catch {
      return null;
    }
  }
}

function setLoading(isLoading) {
  submitButton.disabled = isLoading;
  urlInput.disabled = isLoading;
  form.classList.toggle('is-loading', isLoading);
}

function showMessage(text, type) {
  message.textContent = text;
  message.className = type ? `message ${type}` : 'message';
}

function showResult(payload) {
  const groups = getUrlGroups(payload);
  const primaryUrl =
    payload.primaryAssetUrl ||
    groups.javascript[0]?.url ||
    groups.css[0]?.url ||
    groups.html[0]?.url ||
    payload.bundleUrl;
  const warnings = payload.warnings || [];

  currentPrimaryUrl = primaryUrl;
  bundleLink.href = primaryUrl;
  bundleLink.textContent = primaryUrl;
  renderUrlGroups(groups);
  warningText.textContent = warnings.length
    ? `${warnings.length} asset${warnings.length === 1 ? '' : 's'} could not be inlined.`
    : '';
  resultPanel.hidden = false;
}

function hideResult() {
  currentPrimaryUrl = '';
  resultPanel.hidden = true;
  bundleLink.href = '#';
  bundleLink.textContent = '';
  htmlList.replaceChildren();
  cssList.replaceChildren();
  jsList.replaceChildren();
  htmlCount.textContent = '0';
  cssCount.textContent = '0';
  jsCount.textContent = '0';
  warningText.textContent = '';
}

function getUrlGroups(payload) {
  const assetUrls = payload.assetUrls || {};

  return {
    html: uniqueItems([
      { type: 'source', url: payload.finalUrl || payload.sourceUrl },
      { type: 'snapshot', url: payload.bundleUrl }
    ]),
    css: uniqueItems([
      ...(assetUrls.stylesheets || []).map((url) => ({ type: 'stylesheet', url })),
      ...(assetUrls.imports || []).map((url) => ({ type: 'import', url }))
    ]),
    javascript: uniqueItems((assetUrls.scripts || []).map((url) => ({ type: 'script', url })))
  };
}

function renderUrlGroups(groups) {
  renderUrlList(htmlList, htmlCount, groups.html);
  renderUrlList(cssList, cssCount, groups.css);
  renderUrlList(jsList, jsCount, groups.javascript);
}

function renderUrlList(list, count, items) {
  list.replaceChildren();
  count.textContent = String(items.length);

  if (!items.length) {
    const emptyRow = document.createElement('li');
    emptyRow.className = 'empty-row';
    emptyRow.textContent = 'No URLs found.';
    list.append(emptyRow);
    return;
  }

  for (const item of items.slice(0, 32)) {
    const row = document.createElement('li');
    const type = document.createElement('span');
    const link = document.createElement('a');

    type.textContent = item.type;
    link.href = item.url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = item.url;
    row.append(type, link);
    list.append(row);
  }
}

function uniqueItems(items) {
  const seen = new Set();
  const unique = [];

  for (const item of items) {
    if (!item.url || seen.has(item.url)) {
      continue;
    }

    seen.add(item.url);
    unique.push(item);
  }

  return unique;
}
