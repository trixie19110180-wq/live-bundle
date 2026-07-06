const form = document.querySelector('#bundle-form');
const urlInput = document.querySelector('#url-input');
const submitButton = document.querySelector('#submit-button');
const message = document.querySelector('#message');
const resultPanel = document.querySelector('#result-panel');
const bundleLink = document.querySelector('#bundle-link');
const copyButton = document.querySelector('#copy-button');
const assetList = document.querySelector('#asset-list');
const snapshotLink = document.querySelector('#snapshot-link');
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
  const assetItems = getAssetItems(payload.assetUrls);
  const primaryUrl = payload.primaryAssetUrl || assetItems[0]?.url || payload.bundleUrl;
  const warnings = payload.warnings || [];

  currentPrimaryUrl = primaryUrl;
  bundleLink.href = primaryUrl;
  bundleLink.textContent = primaryUrl;
  snapshotLink.href = payload.bundleUrl;
  snapshotLink.textContent = payload.bundleUrl;
  renderAssetList(assetItems, primaryUrl);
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
  snapshotLink.href = '#';
  snapshotLink.textContent = '';
  assetList.replaceChildren();
  warningText.textContent = '';
}

function getAssetItems(assetUrls = {}) {
  return [
    ...(assetUrls.scripts || []).map((url) => ({ type: 'script', url })),
    ...(assetUrls.stylesheets || []).map((url) => ({ type: 'css', url })),
    ...(assetUrls.imports || []).map((url) => ({ type: 'css import', url }))
  ];
}

function renderAssetList(assetItems, primaryUrl) {
  assetList.replaceChildren();

  const remainingAssets = assetItems.filter((item) => item.url !== primaryUrl);

  if (!remainingAssets.length) {
    return;
  }

  for (const item of remainingAssets.slice(0, 24)) {
    const row = document.createElement('li');
    const type = document.createElement('span');
    const link = document.createElement('a');

    type.textContent = item.type;
    link.href = item.url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = item.url;
    row.append(type, link);
    assetList.append(row);
  }
}
