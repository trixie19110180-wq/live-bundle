import * as cheerio from 'cheerio';
import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';

const PAGE_TIMEOUT_MS = readNumberEnv('PAGE_TIMEOUT_MS', 15000);
const ASSET_TIMEOUT_MS = readNumberEnv('ASSET_TIMEOUT_MS', 10000);
const MAX_HTML_BYTES = readNumberEnv('MAX_HTML_BYTES', 5 * 1024 * 1024);
const MAX_ASSET_BYTES = readNumberEnv('MAX_ASSET_BYTES', 2 * 1024 * 1024);
const MAX_ASSETS = readNumberEnv('MAX_ASSETS', 80);
const MAX_CSS_IMPORT_DEPTH = readNumberEnv('MAX_CSS_IMPORT_DEPTH', 3);
const USER_AGENT =
  process.env.LIVEBUNDLE_USER_AGENT ||
  'LiveBundle/1.0 (+https://github.com/your-username/livebundle; bundled snapshot generator)';

export class BundleError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'BundleError';
    this.statusCode = statusCode;
  }
}

export async function validatePublicUrl(rawUrl) {
  const parsedUrl = parseInputUrl(rawUrl);

  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new BundleError('Only http and https website URLs can be bundled.');
  }

  if (isBlockedHostname(parsedUrl.hostname)) {
    throw new BundleError('Enter a public website URL. Local and private network URLs are not allowed.');
  }

  let addresses;
  try {
    addresses = await lookup(parsedUrl.hostname, { all: true, verbatim: false });
  } catch {
    throw new BundleError('That website host could not be found.');
  }

  if (!addresses.length || addresses.some((address) => isBlockedIp(address.address))) {
    throw new BundleError('Enter a public website URL. Local and private network URLs are not allowed.');
  }

  parsedUrl.hash = '';
  return parsedUrl.href;
}

export async function createBundle(sourceUrl, { bundlesDir }) {
  const warnings = [];
  const assetUrls = {
    stylesheets: [],
    scripts: [],
    imports: []
  };
  const page = await fetchText(sourceUrl, {
    label: 'The website',
    maxBytes: MAX_HTML_BYTES,
    timeoutMs: PAGE_TIMEOUT_MS,
    accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
  });

  if (!looksLikeHtml(page.text, page.contentType)) {
    throw new BundleError('The URL was fetched, but it did not return an HTML page.');
  }

  const $ = cheerio.load(page.text, {
    decodeEntities: false,
    scriptingEnabled: false
  });

  $('meta[http-equiv]').each((_, element) => {
    const httpEquiv = $(element).attr('http-equiv')?.toLowerCase();

    if (httpEquiv === 'content-security-policy') {
      $(element).remove();
    }
  });

  ensureHead($);
  const documentBaseUrl = getDocumentBaseUrl($, page.finalUrl);

  $('head').prepend(
    `<meta name="livebundle-source" content="${escapeAttribute(page.finalUrl)}">`
  );

  if (!$('base[href]').length) {
    $('head').prepend(`<base href="${escapeAttribute(page.finalUrl)}">`);
  }

  absolutizeDocumentUrls($, documentBaseUrl);
  await inlineStylesheets($, documentBaseUrl, warnings, assetUrls);
  await inlineScripts($, documentBaseUrl, warnings, assetUrls);

  const id = randomUUID();
  const warningComment = buildWarningComment(warnings);
  const html = ensureDoctype(`${warningComment}${$.html()}`);
  const bundleFile = path.join(bundlesDir, `${id}.html`);

  await fs.mkdir(bundlesDir, { recursive: true });
  await fs.writeFile(bundleFile, html, 'utf8');

  return {
    id,
    sourceUrl,
    finalUrl: page.finalUrl,
    filePath: bundleFile,
    assetUrls,
    warnings
  };
}

async function inlineStylesheets($, documentBaseUrl, warnings, assetUrls) {
  const stylesheetLinks = $('link[rel~="stylesheet"][href]').toArray().slice(0, MAX_ASSETS);

  for (const element of stylesheetLinks) {
    const link = $(element);
    const href = link.attr('href');
    const stylesheetUrl = resolveHttpUrl(href, documentBaseUrl);

    if (!stylesheetUrl) {
      continue;
    }

    addUniqueUrl(assetUrls.stylesheets, stylesheetUrl);

    try {
      const asset = await fetchText(stylesheetUrl, {
        label: 'A stylesheet',
        maxBytes: MAX_ASSET_BYTES,
        timeoutMs: ASSET_TIMEOUT_MS,
        accept: 'text/css,*/*;q=0.8'
      });
      const css = await collectCss(asset.text, asset.finalUrl, warnings, assetUrls, 0);
      const media = link.attr('media');
      const nonce = link.attr('nonce');
      const styleAttrs = attributesToString({
        media,
        nonce,
        'data-livebundle-source': asset.finalUrl
      });

      link.replaceWith(`<style${styleAttrs}>\n${escapeStyleContent(css)}\n</style>`);
    } catch (error) {
      warnings.push(formatAssetWarning('stylesheet', stylesheetUrl, error));
      link.attr('href', stylesheetUrl);
      link.attr('data-livebundle-warning', 'This stylesheet could not be inlined.');
    }
  }
}

async function inlineScripts($, documentBaseUrl, warnings, assetUrls) {
  const scripts = $('script[src]').toArray().slice(0, MAX_ASSETS);

  for (const element of scripts) {
    const script = $(element);
    const src = script.attr('src');
    const scriptUrl = resolveHttpUrl(src, documentBaseUrl);

    if (!scriptUrl) {
      continue;
    }

    addUniqueUrl(assetUrls.scripts, scriptUrl);

    try {
      const asset = await fetchText(scriptUrl, {
        label: 'A script',
        maxBytes: MAX_ASSET_BYTES,
        timeoutMs: ASSET_TIMEOUT_MS,
        accept: 'application/javascript,text/javascript,*/*;q=0.8'
      });
      const attrs = { ...element.attribs };
      delete attrs.src;
      delete attrs.integrity;
      delete attrs.crossorigin;
      delete attrs.async;
      delete attrs.defer;
      attrs['data-livebundle-source'] = asset.finalUrl;

      script.replaceWith(
        `<script${attributesToString(attrs)}>\n${escapeScriptContent(asset.text)}\n</script>`
      );
    } catch (error) {
      warnings.push(formatAssetWarning('script', scriptUrl, error));
      script.attr('src', scriptUrl);
      script.attr('data-livebundle-warning', 'This script could not be inlined.');
    }
  }
}

async function collectCss(css, cssUrl, warnings, assetUrls, depth) {
  if (depth >= MAX_CSS_IMPORT_DEPTH) {
    return rewriteCssUrls(css, cssUrl);
  }

  const importPattern =
    /@import\s+(?:url\(\s*)?(?:"([^"]+)"|'([^']+)'|([^'")\s;]+))(?:\s*\))?([^;]*);/gi;
  let output = '';
  let lastIndex = 0;
  let match;

  while ((match = importPattern.exec(css)) !== null) {
    output += css.slice(lastIndex, match.index);
    const importTarget = match[1] || match[2] || match[3];
    const mediaQuery = match[4]?.trim();
    const importUrl = resolveHttpUrl(importTarget, cssUrl);

    if (!importUrl) {
      output += match[0];
      lastIndex = importPattern.lastIndex;
      continue;
    }

    addUniqueUrl(assetUrls.imports, importUrl);

    try {
      const imported = await fetchText(importUrl, {
        label: 'An imported stylesheet',
        maxBytes: MAX_ASSET_BYTES,
        timeoutMs: ASSET_TIMEOUT_MS,
        accept: 'text/css,*/*;q=0.8'
      });
      const importedCss = await collectCss(
        imported.text,
        imported.finalUrl,
        warnings,
        assetUrls,
        depth + 1
      );
      output += mediaQuery ? `@media ${mediaQuery} {\n${importedCss}\n}` : importedCss;
    } catch (error) {
      warnings.push(formatAssetWarning('imported stylesheet', importUrl, error));
      output += `@import url("${escapeCssUrl(importUrl)}")${mediaQuery ? ` ${mediaQuery}` : ''};`;
    }

    lastIndex = importPattern.lastIndex;
  }

  output += css.slice(lastIndex);
  return rewriteCssUrls(output, cssUrl);
}

async function fetchText(url, { label, maxBytes, timeoutMs, accept }) {
  let response;
  let finalUrl;

  try {
    ({ response, finalUrl } = await fetchWithRedirects(url, { timeoutMs, accept }));
  } catch (error) {
    if (error instanceof BundleError) {
      throw error;
    }

    throw new BundleError(`${label} could not be fetched.`, 502);
  }

  if (!response.ok) {
    throw new BundleError(`${label} returned HTTP ${response.status}.`, 502);
  }

  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > maxBytes) {
    throw new BundleError(`${label} is too large to bundle.`);
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (buffer.byteLength > maxBytes) {
    throw new BundleError(`${label} is too large to bundle.`);
  }

  const contentType = response.headers.get('content-type') || '';

  return {
    text: decodeBuffer(buffer, contentType),
    finalUrl,
    contentType
  };
}

async function fetchWithRedirects(url, { timeoutMs, accept }) {
  let currentUrl = await validatePublicUrl(url);

  for (let redirectCount = 0; redirectCount <= 5; redirectCount += 1) {
    const response = await fetch(currentUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        accept,
        'user-agent': USER_AGENT
      }
    });

    if (![301, 302, 303, 307, 308].includes(response.status)) {
      return { response, finalUrl: currentUrl };
    }

    const location = response.headers.get('location');
    if (!location) {
      throw new BundleError('The website redirected without sending a destination URL.', 502);
    }

    currentUrl = await validatePublicUrl(new URL(location, currentUrl).href);
  }

  throw new BundleError('The website redirected too many times.', 502);
}

function absolutizeDocumentUrls($, baseUrl) {
  const urlAttributes = [
    ['a[href]', 'href'],
    ['area[href]', 'href'],
    ['img[src]', 'src'],
    ['iframe[src]', 'src'],
    ['source[src]', 'src'],
    ['video[src]', 'src'],
    ['video[poster]', 'poster'],
    ['audio[src]', 'src'],
    ['embed[src]', 'src'],
    ['object[data]', 'data'],
    ['form[action]', 'action'],
    ['link[href]', 'href'],
    ['script[src]', 'src']
  ];

  for (const [selector, attribute] of urlAttributes) {
    $(selector).each((_, element) => {
      const value = $(element).attr(attribute);
      const absoluteUrl = resolveAnyUrl(value, baseUrl);

      if (absoluteUrl) {
        $(element).attr(attribute, absoluteUrl);
      }
    });
  }

  $('[srcset]').each((_, element) => {
    const srcset = $(element).attr('srcset');
    const rewritten = rewriteSrcset(srcset, baseUrl);

    if (rewritten) {
      $(element).attr('srcset', rewritten);
    }
  });
}

function getDocumentBaseUrl($, finalUrl) {
  const baseHref = $('base[href]').first().attr('href');

  if (!baseHref) {
    return finalUrl;
  }

  try {
    return new URL(baseHref, finalUrl).href;
  } catch {
    return finalUrl;
  }
}

function ensureHead($) {
  if (!$('html').length) {
    $.root().append('<html></html>');
  }

  if (!$('head').length) {
    $('html').prepend('<head></head>');
  }

  if (!$('body').length) {
    $('html').append('<body></body>');
  }
}

function looksLikeHtml(text, contentType) {
  const lowerContentType = contentType.toLowerCase();
  return lowerContentType.includes('text/html') || /<html[\s>]|<!doctype html/i.test(text);
}

function rewriteCssUrls(css, cssUrl) {
  return css.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (fullMatch, _quote, rawUrl) => {
    const trimmedUrl = rawUrl.trim();
    const absoluteUrl = resolveHttpUrl(trimmedUrl, cssUrl);

    if (!absoluteUrl) {
      return fullMatch;
    }

    return `url("${escapeCssUrl(absoluteUrl)}")`;
  });
}

function rewriteSrcset(srcset, baseUrl) {
  if (!srcset) {
    return '';
  }

  return srcset
    .split(',')
    .map((entry) => {
      const parts = entry.trim().split(/\s+/);
      const absoluteUrl = resolveAnyUrl(parts[0], baseUrl);

      return absoluteUrl ? [absoluteUrl, ...parts.slice(1)].join(' ') : entry.trim();
    })
    .join(', ');
}

function resolveHttpUrl(value, baseUrl) {
  const resolvedUrl = resolveAnyUrl(value, baseUrl);

  if (!resolvedUrl) {
    return null;
  }

  try {
    const parsedUrl = new URL(resolvedUrl);
    return ['http:', 'https:'].includes(parsedUrl.protocol) ? parsedUrl.href : null;
  } catch {
    return null;
  }
}

function resolveAnyUrl(value, baseUrl) {
  if (!value || shouldSkipUrl(value)) {
    return null;
  }

  try {
    return new URL(value, baseUrl).href;
  } catch {
    return null;
  }
}

function shouldSkipUrl(value) {
  const trimmedValue = value.trim().toLowerCase();
  return (
    !trimmedValue ||
    trimmedValue.startsWith('#') ||
    trimmedValue.startsWith('data:') ||
    trimmedValue.startsWith('javascript:') ||
    trimmedValue.startsWith('mailto:') ||
    trimmedValue.startsWith('tel:') ||
    trimmedValue.startsWith('sms:') ||
    trimmedValue.startsWith('blob:') ||
    trimmedValue.startsWith('about:')
  );
}

function parseInputUrl(rawUrl) {
  try {
    return new URL(rawUrl);
  } catch {
    try {
      return new URL(`https://${rawUrl}`);
    } catch {
      throw new BundleError('Enter a valid website URL, such as https://example.com.');
    }
  }
}

function isBlockedHostname(hostname) {
  const normalized = hostname.toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized.endsWith('.localhost') ||
    normalized.endsWith('.local') ||
    normalized.endsWith('.internal')
  );
}

function isBlockedIp(address) {
  const ipVersion = net.isIP(address);

  if (ipVersion === 4) {
    const parts = address.split('.').map(Number);
    const [a, b] = parts;

    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }

  if (ipVersion === 6) {
    const normalized = address.toLowerCase();

    if (normalized.startsWith('::ffff:')) {
      const mappedAddress = normalized.replace('::ffff:', '');
      return net.isIP(mappedAddress) === 4 ? isBlockedIp(mappedAddress) : true;
    }

    return (
      normalized === '::' ||
      normalized === '::1' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      /^fe[89ab]/.test(normalized)
    );
  }

  return true;
}

function decodeBuffer(buffer, contentType) {
  const charsetMatch = /charset=([^;]+)/i.exec(contentType);
  const charset = charsetMatch?.[1]?.trim().toLowerCase() || 'utf-8';

  try {
    return new TextDecoder(charset).decode(buffer);
  } catch {
    return new TextDecoder('utf-8').decode(buffer);
  }
}

function attributesToString(attributes) {
  const entries = Object.entries(attributes).filter(([, value]) => value !== undefined && value !== null);

  if (!entries.length) {
    return '';
  }

  return entries
    .map(([key, value]) => {
      if (value === '') {
        return ` ${key}`;
      }

      return ` ${key}="${escapeAttribute(String(value))}"`;
    })
    .join('');
}

function escapeAttribute(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function escapeStyleContent(value) {
  return value.replace(/<\/style/gi, '<\\/style');
}

function escapeScriptContent(value) {
  return value.replace(/<\/script/gi, '<\\/script');
}

function escapeCssUrl(value) {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
}

function ensureDoctype(html) {
  return /^<!doctype/i.test(html.trimStart()) ? html : `<!doctype html>\n${html}`;
}

function buildWarningComment(warnings) {
  if (!warnings.length) {
    return '';
  }

  const lines = warnings.map((warning) => `- ${warning.replaceAll('--', '-')}`);
  return `<!--\nLiveBundle warnings:\n${lines.join('\n')}\n-->\n`;
}

function formatAssetWarning(type, url, error) {
  const message = error instanceof Error ? error.message : 'Unknown error';
  return `Could not inline ${type} ${url}: ${message}`;
}

function addUniqueUrl(urls, url) {
  if (!urls.includes(url)) {
    urls.push(url);
  }
}

function readNumberEnv(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
