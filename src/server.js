import express from 'express';
import { constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BundleError, createBundle, validatePublicUrl } from './lib/bundler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');
const defaultBundlesDir = path.join(rootDir, 'data', 'bundles');
const preferredBundlesDir = process.env.BUNDLE_DIR
  ? path.resolve(rootDir, process.env.BUNDLE_DIR)
  : defaultBundlesDir;
const bundlesDir = await getWritableBundleDir(preferredBundlesDir, defaultBundlesDir);
const port = process.env.PORT || 3000;

const app = express();

app.set('trust proxy', 1);
app.use(express.json({ limit: '32kb' }));
app.use(express.static(publicDir));

app.post('/api/bundle', async (req, res) => {
  const rawUrl = req.body?.url;

  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    return res.status(400).json({ error: 'Enter a website URL before generating a bundle.' });
  }

  try {
    const targetUrl = await validatePublicUrl(rawUrl.trim());
    const bundle = await createBundle(targetUrl, { bundlesDir });
    const bundlePath = `/bundle/${bundle.id}`;
    const bundleUrl = `${getRequestOrigin(req)}${bundlePath}`;

    return res.status(201).json({
      id: bundle.id,
      sourceUrl: bundle.sourceUrl,
      finalUrl: bundle.finalUrl,
      bundlePath,
      bundleUrl,
      primaryAssetUrl: getPrimaryAssetUrl(bundle.assetUrls),
      assetUrls: bundle.assetUrls,
      warnings: bundle.warnings
    });
  } catch (error) {
    const statusCode = error instanceof BundleError ? error.statusCode : 500;
    const message =
      error instanceof BundleError
        ? error.message
        : 'The page could not be bundled right now. Try another public URL.';

    return res.status(statusCode).json({ error: message });
  }
});

app.get('/bundle/:id', async (req, res) => {
  const { id } = req.params;

  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return res.status(404).send('Bundle not found.');
  }

  const filePath = path.join(bundlesDir, `${id}.html`);

  try {
    await fs.access(filePath);
    return res.sendFile(filePath);
  } catch {
    return res.status(404).send('Bundle not found.');
  }
});

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

app.use((_req, res) => {
  res.status(404).send('Not found.');
});

app.listen(port, () => {
  console.log(`LiveBundle is running on port ${port}`);
  console.log(`Saving generated bundles in ${bundlesDir}`);
});

async function getWritableBundleDir(preferredDir, fallbackDir) {
  try {
    await ensureWritableDir(preferredDir);
    return preferredDir;
  } catch (error) {
    if (preferredDir === fallbackDir) {
      throw error;
    }

    console.warn(
      `Bundle directory "${preferredDir}" is not writable. Falling back to "${fallbackDir}".`
    );
    await ensureWritableDir(fallbackDir);
    return fallbackDir;
  }
}

async function ensureWritableDir(directory) {
  await fs.mkdir(directory, { recursive: true });
  await fs.access(directory, fsConstants.W_OK);
}

function getRequestOrigin(req) {
  const configuredBaseUrl = process.env.PUBLIC_BASE_URL?.replace(/\/+$/, '');

  if (configuredBaseUrl) {
    return configuredBaseUrl;
  }

  return `${req.protocol}://${req.get('host')}`;
}

function getPrimaryAssetUrl(assetUrls) {
  return assetUrls.scripts[0] || assetUrls.stylesheets[0] || assetUrls.imports[0] || null;
}
