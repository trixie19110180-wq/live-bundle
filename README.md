# LiveBundle

LiveBundle is a Node.js and Express web app that finds website bundle asset URLs and creates hosted bundled snapshots of public web pages. A user enters a website URL, the backend fetches the page, finds linked CSS and JavaScript files such as `/_next/static/chunks/...js`, attempts to inline those assets, saves the generated HTML file locally, and returns both the discovered asset URLs and a snapshot URL such as `/bundle/:id`.

## Project Structure

```text
LiveBundle/
├── data/
│   └── bundles/
│       └── .gitkeep
├── python/
│   ├── LiveBundle/
│   │   └── __init__.py
│   └── README.md
├── public/
│   ├── app.js
│   ├── index.html
│   └── styles.css
├── src/
│   ├── lib/
│   │   └── bundler.js
│   └── server.js
├── .gitignore
├── .node-version
├── package.json
├── README.md
└── render.yaml
```

## Run Locally

Requirements:

- Node.js 20.18.0 or newer, below Node 25
- npm

Install and start:

```bash
npm install
npm start
```

Open:

```text
http://localhost:3000
```

Development mode:

```bash
npm run dev
```

Syntax check:

```bash
npm run check
```

Generated bundle files are saved to:

```text
data/bundles/
```

## Push to GitHub

From inside the `LiveBundle` folder:

```bash
git init
git add .
git commit -m "Initial LiveBundle app"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO_NAME.git
git push -u origin main
```

## Deploy on Render

Option 1: use the included `render.yaml`.

1. Push this folder to GitHub.
2. In Render, create a new Blueprint from the repository.
3. Render reads `render.yaml`, installs dependencies, and starts the app with `npm start`.

Option 2: create a Render Web Service manually.

Use these settings:

```text
Runtime: Node
Build Command: npm install
Start Command: npm start
```

Environment variables:

```text
NODE_ENV=production
NODE_VERSION=20.18.0
BUNDLE_DIR=data/bundles
```

For a free Render Web Service, use `BUNDLE_DIR=data/bundles`. Bundles will work, but generated files can disappear when Render restarts or redeploys the service.

If you later attach a persistent Render disk, mount it somewhere writable and set `BUNDLE_DIR` to a folder inside that mount. For example, if the disk is mounted at `/var/data`, use:

```text
BUNDLE_DIR=/var/data/bundles
```

If `BUNDLE_DIR` points to a folder the service cannot write to, the app logs a warning and falls back to `data/bundles`.

Optional environment variables:

```text
PUBLIC_BASE_URL=https://your-render-service.onrender.com
PAGE_TIMEOUT_MS=15000
ASSET_TIMEOUT_MS=10000
MAX_HTML_BYTES=5242880
MAX_ASSET_BYTES=2097152
MAX_ASSETS=80
MAX_CSS_IMPORT_DEPTH=3
LIVEBUNDLE_USER_AGENT=LiveBundle/1.0
```

`PUBLIC_BASE_URL` is optional. Without it, the app builds generated bundle URLs from the incoming request host.

## How Bundling Works

The backend:

1. Validates that the submitted URL is public HTTP or HTTPS.
2. Fetches the target page HTML.
3. Parses the HTML.
4. Finds linked CSS and JavaScript bundle files.
5. Converts common relative asset URLs to absolute URLs.
6. Returns the discovered source asset URLs to the frontend.
7. Attempts to inline linked stylesheets.
8. Attempts to inline linked scripts.
9. Saves the generated HTML file locally.
10. Serves the snapshot at `/bundle/:id`.

The frontend shows the first discovered JavaScript bundle URL as the main result when available, then separates the collected URLs into HTML, CSS, and JavaScript sections.

## Python Import Client

This repo includes a small Python client in `python/LiveBundle`.

Install it from GitHub on any computer with Python and pip:

```bash
pip install "git+https://github.com/trixie19110180-wq/live-bundle.git#subdirectory=python"
```

In Google Colab:

```python
!pip install "git+https://github.com/trixie19110180-wq/live-bundle.git#subdirectory=python"
```

Then:

```python
import LiveBundle

urls = LiveBundle.fetchBundles("https://example.com")
print(urls)
```

From the project root:

```python
import sys

sys.path.append("python")

import LiveBundle

urls = LiveBundle.fetchBundles("https://example.com")
print(urls)
```

If you want this exact direct function call:

```python
import sys

sys.path.append("python")

from LiveBundle import fetchBundles

urls = fetchBundles("https://example.com")
print(urls)
```

Output shape:

```python
{
    "HTML": ["https://example.com/", "https://live-bundle.onrender.com/bundle/..."],
    "CSS": ["https://example.com/styles.css"],
    "JS": ["https://example.com/app.js"]
}
```

## Limitations

LiveBundle creates a best-effort snapshot, not a perfect clone.

Some pages may not bundle correctly because of:

- CORS and origin restrictions
- Bot protection or blocked scraping
- Authentication-protected pages
- Dynamic JavaScript rendering
- Server-side sessions
- Third-party API calls
- Large CSS or JavaScript files
- Assets loaded later by JavaScript
- Images, fonts, videos, and iframes that remain external
- Relative paths that depend on unusual base URL behavior
- Content Security Policy rules from the original site

For security, local network, localhost, and private IP URLs are rejected.
