import fs from 'node:fs';
import path from 'node:path';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const EMBEDS_PATH = path.resolve(process.cwd(), 'embed_providers.json');
const SEED_DOMAINS_PATH = path.resolve(process.cwd(), 'source_domains.json');
const DEFAULT_NAMESPACE_ID = '4d8a8b30e668412596ca7b9cabfecdb4';

const BLOCKED_REDIRECT_HOSTS = /(?:^|\.)(google\.com|bing\.com|duckduckgo\.com|yahoo\.com|yandex\.[a-z]+|bonuscaf\.com|bit\.ly|tinyurl\.com|t\.me|telegram\.me|discord\.gg)$/i;
const PARKING_BODY_RE = /forsale\.min\.js|sedoparking|afternic|hugedomains|domain may be for sale|buy this domain|parked free/i;

function loadSeedDomains() {
  if (!fs.existsSync(SEED_DOMAINS_PATH)) return {};
  const parsed = JSON.parse(fs.readFileSync(SEED_DOMAINS_PATH, 'utf8'));
  const domains = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (typeof v === 'string' && /^https?:\/\//i.test(v)) domains[k] = v.trim().replace(/\/+$/, '');
  }
  return domains;
}

function loadEmbedProviders() {
  if (!fs.existsSync(EMBEDS_PATH)) throw new Error('Missing embed_providers.json');
  const parsed = JSON.parse(fs.readFileSync(EMBEDS_PATH, 'utf8'));
  if (!Array.isArray(parsed) || !parsed.length) throw new Error('embed_providers.json must be a non-empty array');
  return parsed;
}

function isAllowedTarget(urlStr) {
  try {
    const u = new URL(urlStr);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !BLOCKED_REDIRECT_HOSTS.test(u.hostname);
  } catch {
    return false;
  }
}

async function probeUrl(label, startUrl, { checkFrameHeaders = false } = {}) {
  let target = startUrl;
  const visited = new Set([startUrl]);

  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(target, {
      redirect: 'manual',
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(8000),
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) break;
      const next = new URL(loc, target).toString();
      if (!isAllowedTarget(next) || visited.has(next)) {
        return { ok: false, reason: `skipped redirect -> ${next}` };
      }
      visited.add(next);
      target = next;
      continue;
    }

    if (res.status !== 200 && res.status !== 403) {
      return { ok: false, reason: `status ${res.status}`, status: res.status };
    }

    if (checkFrameHeaders) {
      const xfo = res.headers.get('x-frame-options') || '';
      const csp = res.headers.get('content-security-policy') || '';
      const fa = (csp.match(/frame-ancestors[^;]*/i) || [])[0] || '';
      if (/deny|sameorigin/i.test(xfo) || /frame-ancestors\s+('none'|'self')/i.test(fa)) {
        return { ok: false, reason: `frame-blocked (${xfo || fa})`, frameBlocked: true };
      }
    }

    const body = res.status === 200 ? await res.text() : '';
    if (body && PARKING_BODY_RE.test(body)) {
      return { ok: false, reason: 'parking page detected' };
    }

    if (body && body.length < 20000) {
      const meta = body.match(/<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=([^"'\s>]+)/i);
      if (meta?.[1]) {
        const next = new URL(meta[1], target).toString();
        if (isAllowedTarget(next) && !visited.has(next)) {
          visited.add(next);
          target = next;
          continue;
        }
      }
    }

    return { ok: true, origin: new URL(target).origin };
  }

  return { ok: false, reason: 'redirect loop' };
}

async function runBatched(items, size, fn) {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(fn));
  }
}

async function probeNumberedFallback(key, url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const m = u.hostname.match(/^((?:www\.)?(?:moviesda|new|v|m|ww))(\d+)(\..+)$/i);
  if (!m) return null;
  const baseNum = parseInt(m[2], 10);
  for (let step = 1; step <= 5; step++) {
    const candidate = `${u.protocol}//${m[1]}${baseNum + step}${m[3]}`;
    try {
      const res = await probeUrl(`${key}#${baseNum + step}`, candidate);
      if (res.ok) return res.origin;
    } catch {}
  }
  return null;
}

async function refreshSourceDomains(baseDomains) {
  const entries = Object.entries(baseDomains);
  const updated = { ...baseDomains };
  let changed = 0;

  await runBatched(entries, 6, async ([key, url]) => {
    let okOrigin = null;
    try {
      const res = await probeUrl(key, url);
      if (res.ok) okOrigin = res.origin;
      else console.log(`[domains] ${key}: ${res.reason} on ${url}`);
    } catch (err) {
      console.log(`[domains] ${key}: probe failed (${err.message}) on ${url}`);
    }

    if (!okOrigin) {
      okOrigin = await probeNumberedFallback(key, url);
      if (okOrigin) console.log(`[domains] ${key}: numbered fallback ${url} -> ${okOrigin}`);
    }

    if (okOrigin && okOrigin !== url) {
      console.log(`[domains] ${key}: updated ${url} -> ${okOrigin}`);
      updated[key] = okOrigin;
      changed++;
    } else if (!okOrigin) {
      console.log(`[domains] ${key}: keeping ${url}`);
    }
  });

  console.log(`[domains] Checked ${entries.length} domains (${changed} updated)`);
  return updated;
}

function templateOrigin(tpl) {
  return new URL(tpl.replace(/\{[^}]+\}/g, '1')).origin;
}

function swapOrigin(provider, nextOrigin) {
  const mOrig = templateOrigin(provider.movieTemplate);
  const tOrig = templateOrigin(provider.tvTemplate);
  return {
    ...provider,
    movieTemplate: provider.movieTemplate.replace(mOrig, nextOrigin),
    tvTemplate: provider.tvTemplate.replace(tOrig, nextOrigin),
  };
}

function mergeEmbedOrigins(seedEmbeds, kvEmbeds) {
  if (!Array.isArray(kvEmbeds) || !kvEmbeds.length) return seedEmbeds;
  const kvMap = new Map(kvEmbeds.filter((p) => p && p.id && p.movieTemplate).map((p) => [p.id, p]));
  return seedEmbeds.map((seed) => {
    const kv = kvMap.get(seed.id);
    if (!kv) return seed;
    try {
      const kvOrigin = templateOrigin(kv.movieTemplate);
      if (kvOrigin !== templateOrigin(seed.movieTemplate)) return swapOrigin(seed, kvOrigin);
    } catch {}
    return seed;
  });
}

async function refreshEmbedProviders(providers, seedById = new Map()) {
  const active = [];
  let dropped = 0;
  let rotated = 0;

  await runBatched(providers, 6, async (p) => {
    const testUrl = p.movieTemplate.replaceAll('{id}', '550');
    const origOrigin = templateOrigin(p.movieTemplate);
    try {
      let res = await probeUrl(p.id, testUrl, { checkFrameHeaders: true });
      const seed = seedById.get(p.id);
      if (!res.ok && seed && templateOrigin(seed.movieTemplate) !== origOrigin) {
        const seedRes = await probeUrl(p.id, seed.movieTemplate.replaceAll('{id}', '550'), { checkFrameHeaders: true });
        if (seedRes.ok) {
          console.log(`[embeds] ${p.id}: fell back to seed origin ${seedRes.origin}`);
          active.push(swapOrigin(seed, seedRes.origin));
          return;
        }
      }
      if (!res.ok) {
        if (res.frameBlocked || res.status === 404 || res.status === 410) {
          console.log(`[embeds] ${p.id}: dropped (${res.reason})`);
          dropped++;
          return;
        }
        console.log(`[embeds] ${p.id}: ${res.reason}, keeping`);
        active.push(p);
        return;
      }

      if (res.origin !== origOrigin) {
        console.log(`[embeds] ${p.id}: rotated ${origOrigin} -> ${res.origin}`);
        rotated++;
        active.push(swapOrigin(p, res.origin));
      } else {
        active.push(p);
      }
    } catch (err) {
      console.log(`[embeds] ${p.id}: probe failed (${err.message}), keeping`);
      active.push(p);
    }
  });

  const order = new Map(providers.map((p, i) => [p.id, i]));
  active.sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));
  console.log(`[embeds] Checked ${providers.length} providers (${active.length} active, ${rotated} rotated, ${dropped} dropped)`);
  return active;
}

async function getKvKey(accountId, namespaceId, apiToken, key) {
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/storage/kv/namespaces/${namespaceId}/values/${encodeURIComponent(key)}`;
  const res = await fetch(endpoint, { headers: { Authorization: `Bearer ${apiToken}` } });
  if (res.status === 404) return null;
  const text = await res.text();
  if (!res.ok) throw new Error(`KV GET ${key} failed (${res.status}): ${text}`);
  return JSON.parse(text);
}

async function putKvKey(accountId, namespaceId, apiToken, key, value) {
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/storage/kv/namespaces/${namespaceId}/values/${encodeURIComponent(key)}`;
  const res = await fetch(endpoint, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'text/plain',
    },
    body: JSON.stringify(value),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`KV PUT ${key} failed (${res.status}): ${text}`);
  console.log(`[kv] Updated ${key} in namespace ${namespaceId}`);
}

async function main() {
  const shouldPush = process.argv.includes('--push');
  const outFlagIdx = process.argv.indexOf('--out-dir');
  const outDir = outFlagIdx !== -1 && process.argv[outFlagIdx + 1] ? process.argv[outFlagIdx + 1] : null;

  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim();
  const namespaceId = (process.env.CLOUDFLARE_KV_NAMESPACE_ID || DEFAULT_NAMESPACE_ID).trim();

  const seedDomains = loadSeedDomains();
  const seedEmbeds = loadEmbedProviders();
  let currentDomains = seedDomains;
  let currentEmbeds = seedEmbeds;
  if (accountId && apiToken) {
    const [kvDomains, kvEmbeds] = await Promise.all([
      getKvKey(accountId, namespaceId, apiToken, 'source_domains'),
      getKvKey(accountId, namespaceId, apiToken, 'embed_providers'),
    ]);
    if (kvDomains && typeof kvDomains === 'object') {
      currentDomains = { ...seedDomains, ...kvDomains };
      console.log(`[kv] Loaded ${Object.keys(kvDomains).length} domains from KV`);
    }
    if (Array.isArray(kvEmbeds) && kvEmbeds.length) {
      currentEmbeds = mergeEmbedOrigins(seedEmbeds, kvEmbeds);
      console.log(`[kv] Loaded ${kvEmbeds.length} embeds from KV`);
    }
  }
  if (!Object.keys(currentDomains).length) throw new Error('No source domains found in KV or source_domains.json');

  const seedById = new Map(seedEmbeds.map((p) => [p.id, p]));
  const [embedProviders, sourceDomains] = await Promise.all([
    refreshEmbedProviders(currentEmbeds, seedById),
    refreshSourceDomains(currentDomains),
  ]);

  if (outDir) {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'embed_providers.json'), JSON.stringify(embedProviders, null, 2));
    fs.writeFileSync(path.join(outDir, 'source_domains.json'), JSON.stringify(sourceDomains, null, 2));
    console.log(`Wrote JSON outputs to ${outDir}`);
  }

  if (shouldPush) {
    if (!accountId || !apiToken) throw new Error('Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN');
    await putKvKey(accountId, namespaceId, apiToken, 'embed_providers', embedProviders);
    await putKvKey(accountId, namespaceId, apiToken, 'source_domains', sourceDomains);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
