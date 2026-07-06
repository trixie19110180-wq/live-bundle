const form = document.querySelector('#bundle-form');
const urlInput = document.querySelector('#url-input');
const submitButton = document.querySelector('#submit-button');
const message = document.querySelector('#message');
const resultPanel = document.querySelector('#result-panel');
const bundleLink = document.querySelector('#bundle-link');
const copyButton = document.querySelector('#copy-button');
const warningText = document.querySelector('#warning-text');

let currentBundleUrl = '';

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

    showResult(payload.bundleUrl, payload.warnings || []);
    showMessage('Bundle generated.', 'success');
  } catch (error) {
    showMessage(error.message || 'The website could not be bundled.', 'error');
  } finally {
    setLoading(false);
  }
});

copyButton.addEventListener('click', async () => {
  if (!currentBundleUrl) {
    return;
  }

  try {
    await navigator.clipboard.writeText(currentBundleUrl);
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

function showResult(url, warnings) {
  currentBundleUrl = url;
  bundleLink.href = url;
  bundleLink.textContent = url;
  warningText.textContent = warnings.length
    ? `${warnings.length} asset${warnings.length === 1 ? '' : 's'} could not be inlined.`
    : '';
  resultPanel.hidden = false;
}

function hideResult() {
  currentBundleUrl = '';
  resultPanel.hidden = true;
  bundleLink.href = '#';
  bundleLink.textContent = '';
  warningText.textContent = '';
}
