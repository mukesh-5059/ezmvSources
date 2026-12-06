import fs from 'node:fs';
import path from 'node:path';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const EMBED_TRACKER_URL = 'https://raw.githubusercontent.com/Astralchemist/tmdb-embed-providers/main/src/providers.ts';
const PHISHER_DOMAINS_URL = 'https://raw.githubusercontent.com/phisher98/TVVVV/refs/heads/main/domains.json';
const DEFAULT_NAMESPACE_ID = '4d8a8b30e668412596ca7b9cabfecdb4';

async function fetchText(url, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function toUrlTemplate(raw) {
  return raw
    .replace(/\$\{n\(id\)\}|\$\{id\}/g, '{id}')
    .replace(/\$\{s\}/g, '{s}')
    .replace(/\$\{e\}/g, '{e}');
}

function parseEmbedTracker(source) {
  const providers = [];
  const blockRe = /\{\s*\n\s*id:\s*['"]([^'"]+)['"][\s\S]*?\n\s*\},/g;
  const seen = new Set();

  for (const match of source.matchAll(blockRe)) {
    const block = match[0];
    const id = match[1].trim();
    if (!id || seen.has(id)) continue;

    const labelMatch = block.match(/\blabel:\s*['"]([^'"]+)['"]/);
    const tierMatch = block.match(/\btier:\s*['"](core|extras)['"]/);
    const biasMatch = block.match(/\bbias:\s*['"](global|asian-friendly|anime)['"]/);
    const movieMatch = block.match(/\bbuildMovieUrl:\s*\([^)]*\)\s*=>\s*`([^`]+)`/);
    const tvMatch = block.match(/\bbuildTvUrl:\s*\([^)]*\)\s*=>\s*`([^`]+)`/);
    if (!labelMatch || !movieMatch || !tvMatch) continue;

    const notesMatch = block.match(/\bnotes:\s*(['"])((?:\\.|(?!\1).)*)\1/);
    const description = notesMatch ? notesMatch[2].replace(/\\'/g, "'").trim() : '';

    seen.add(id);
    providers.push({
      id,
      provider: labelMatch[1].trim(),
      tier: tierMatch?.[1] === 'extras' ? 'extras' : 'core',
      bias: biasMatch?.[1] || 'global',
      description,
      movieTemplate: toUrlTemplate(movieMatch[1]),
      tvTemplate: toUrlTemplate(tvMatch[1]),
      sandboxCompatible: !/sandbox/i.test(description),
    });
  }

  return providers;
}

async function fetchEmbedProviders() {
  const raw = await fetchText(EMBED_TRACKER_URL);
  const parsed = parseEmbedTracker(raw);
  if (!parsed.length) throw new Error('Parsed 0 providers from embed tracker');
  console.log(`[embeds] Parsed ${parsed.length} providers from Astralchemist/tmdb-embed-providers`);
  return parsed;
}

async function fetchSourceDomains() {
  const raw = await fetchText(PHISHER_DOMAINS_URL);
  const parsed = JSON.parse(raw);
  const domains = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (typeof v === 'string' && /^https?:\/\//i.test(v)) domains[k] = v.trim().replace(/\/+$/, '');
  }
  const count = Object.keys(domains).length;
  if (!count) throw new Error('Loaded 0 domains from phisher98/TVVVV');
  console.log(`[domains] Loaded ${count} domains from phisher98/TVVVV`);
  return domains;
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

  const [embedProviders, sourceDomains] = await Promise.all([fetchEmbedProviders(), fetchSourceDomains()]);

  if (outDir) {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'embed_providers.json'), JSON.stringify(embedProviders, null, 2));
    fs.writeFileSync(path.join(outDir, 'source_domains.json'), JSON.stringify(sourceDomains, null, 2));
    console.log(`Wrote JSON outputs to ${outDir}`);
  }

  if (shouldPush) {
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
    const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim();
    const namespaceId = (process.env.CLOUDFLARE_KV_NAMESPACE_ID || DEFAULT_NAMESPACE_ID).trim();
    if (!accountId || !apiToken) throw new Error('Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN');

    await putKvKey(accountId, namespaceId, apiToken, 'embed_providers', embedProviders);
    await putKvKey(accountId, namespaceId, apiToken, 'source_domains', sourceDomains);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
