import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const VALID_SUB_FORMATS = new Set(['vtt', 'srt', 'ass']);

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function validateSubtitle(sub, ctx) {
  assert(sub && typeof sub === 'object', `${ctx}: subtitle must be an object`);
  assert(!('title' in sub), `${ctx}: legacy subtitle key "title" is forbidden; use "label"`);
  assert(typeof sub.url === 'string' && /^https?:\/\//i.test(sub.url), `${ctx}: invalid subtitle url`);
  assert(typeof sub.lang === 'string' && sub.lang.trim().length > 0, `${ctx}: subtitle missing lang`);
  assert(typeof sub.label === 'string' && sub.label.trim().length > 0, `${ctx}: subtitle missing label`);
  if (sub.format !== undefined) {
    assert(VALID_SUB_FORMATS.has(sub.format), `${ctx}: invalid subtitle format "${sub.format}"`);
  }
  if (sub.default !== undefined) {
    assert(typeof sub.default === 'boolean', `${ctx}: subtitle default must be boolean`);
  }
}

export function validateStreams(streams, sourceId) {
  assert(Array.isArray(streams), `${sourceId}: scrape() must return an array`);
  streams.forEach((s, i) => {
    const ctx = `${sourceId}[${i}]`;
    assert(s && typeof s === 'object', `${ctx}: stream must be an object`);
    assert(typeof s.url === 'string' && /^https?:\/\//i.test(s.url), `${ctx}: invalid stream url`);
    if (s.headers !== undefined) {
      assert(s.headers && typeof s.headers === 'object' && !Array.isArray(s.headers), `${ctx}: headers must be an object`);
    }
    if (s.subtitles !== undefined) {
      assert(Array.isArray(s.subtitles), `${ctx}: subtitles must be an array`);
      s.subtitles.forEach((sub, j) => validateSubtitle(sub, `${ctx}.subtitles[${j}]`));
    }
  });
}

function createQuickJsFetch() {
  return async (url, opts = {}) => {
    const res = await fetch(url, {
      method: opts.method || 'GET',
      headers: opts.headers,
      body: opts.body,
      signal: AbortSignal.timeout(15000),
    });
    const body = await res.text();
    const headers = {};
    res.headers.forEach((v, k) => { headers[k] = v; });
    return { ok: res.ok, status: res.status, url: res.url, headers, body };
  };
}

function htmlText(str) {
  if (!str) return '';
  return String(str)
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&nbsp;/g, ' ')
    .trim();
}

function base64ToBytes(b64) {
  return Array.from(Buffer.from(String(b64 || ''), 'base64'));
}

function bytesToBase64(bytes) {
  return Buffer.from(bytes).toString('base64');
}

function absUrl(p, base) {
  if (!p) return '';
  if (/^https?:\/\//i.test(p)) return p;
  return `${(base || '').replace(/\/+$/, '')}/${String(p).replace(/^\/+/, '')}`;
}

function loadScraper(filePath, fetchFn) {
  const code = fs.readFileSync(filePath, 'utf8');
  const ctx = vm.createContext({
    fetch: fetchFn,
    console: { log: () => {}, warn: () => {}, error: () => {} },
    atob: (s) => Buffer.from(String(s), 'base64').toString('binary'),
    btoa: (s) => Buffer.from(String(s), 'binary').toString('base64'),
    htmlText,
    base64ToBytes,
    bytesToBase64,
    absUrl,
    setTimeout,
    clearTimeout,
    URL,
    URLSearchParams,
    encodeURIComponent,
    decodeURIComponent,
    JSON,
    Math,
    Date,
    RegExp,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Promise,
  });
  vm.runInContext(code, ctx, { filename: path.basename(filePath) });
  return ctx;
}

function checkSourcesAndRouter() {
  const sources = JSON.parse(fs.readFileSync(path.join(ROOT, 'sources.json'), 'utf8'));
  assert(Array.isArray(sources.stremio_addons), 'sources.json: stremio_addons must be an array');
  assert(Array.isArray(sources.js_extractors), 'sources.json: js_extractors must be an array');

  const routerCode = fs.readFileSync(path.join(ROOT, 'router.js'), 'utf8');
  const routerCtx = vm.createContext({ Array, Object, String, Number, Boolean });
  vm.runInContext(routerCode, routerCtx, { filename: 'router.js' });
  assert(typeof routerCtx.routeMedia === 'function', 'router.js: routeMedia must be a function');

  for (const media of [
    { mediaType: 'movie', genres: ['Action'], originalLanguage: 'en' },
    { mediaType: 'tv', genres: ['Animation'], originalLanguage: 'ja' },
  ]) {
    const batches = routerCtx.routeMedia(media, sources);
    assert(Array.isArray(batches) && batches.length > 0, `router.js returned no batches for ${media.mediaType}`);
  }
  return sources;
}

async function runGogoContractCheck() {
  const mockFetch = async (url) => {
    if (url.includes('graphql.animex.one')) {
      return { ok: true, status: 200, body: JSON.stringify({ data: { catalogAnime: { items: [{ id: 1, titleEnglish: 'Solo Leveling' }] } } }) };
    }
    if (url.includes('/episodes')) {
      return { ok: true, status: 200, body: JSON.stringify([{ number: 1, titles: { en: 'Ep 1' } }]) };
    }
    if (url.includes('/servers')) {
      return { ok: true, status: 200, body: JSON.stringify({ subProviders: [{ id: 'nero', default: true }] }) };
    }
    if (url.includes('/sources')) {
      return {
        ok: true,
        status: 200,
        body: JSON.stringify({
          sources: [{ url: 'https://cdn.example.com/master.m3u8' }],
          headers: { Referer: 'https://animex.one/' },
          tracks: [
            { url: 'https://cdn.example.com/en.vtt', lang: 'en', label: 'English', kind: 'captions', default: true },
            { url: 'https://cdn.example.com/es.srt', label: 'Spanish', kind: 'subtitles' },
            { url: 'https://cdn.example.com/thumbs.vtt', kind: 'thumbnails' },
          ],
        }),
      };
    }
    return { ok: false, status: 404, body: '' };
  };

  const ctx = loadScraper(path.join(ROOT, 'gogo.js'), mockFetch);
  const streams = await ctx.scrape({ title: 'Solo Leveling', mediaType: 'tv', season: 1, episode: 1 });
  validateStreams(streams, 'gogo.js(contract)');
  assert(streams.length === 1 && streams[0].subtitles.length === 2, 'gogo.js(contract): expected 1 stream and 2 filtered subtitles');
}

async function main() {
  const isLive = process.argv.includes('--live');
  const sources = checkSourcesAndRouter();

  const seenFiles = new Set();
  for (const ext of sources.js_extractors) {
    const file = ext.script_url;
    assert(file && fs.existsSync(path.join(ROOT, file)), `Missing extractor script: ${file}`);
    seenFiles.add(file);
  }

  for (const file of seenFiles) {
    const code = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert(!/subtitles[\s\S]{0,400}\btitle\s*:/.test(code), `${file}: appears to emit legacy subtitle "title" field`);
    const ctx = loadScraper(path.join(ROOT, file), createQuickJsFetch());
    assert(typeof ctx.scrape === 'function', `${file}: missing scrape(media) entrypoint`);
    if (typeof ctx.getInfo === 'function') {
      const info = ctx.getInfo();
      assert(info && typeof info.name === 'string' && info.name.trim().length > 0, `${file}: getInfo() must return { name }`);
    }
    console.log(`[ok] ${file}: syntax + entrypoint valid`);
  }

  await runGogoContractCheck();
  console.log('[ok] gogo.js: subtitle contract check passed');

  if (isLive) {
    const sampleBySource = {
      hianime: { title: 'Solo Leveling', mediaType: 'tv', season: 1, episode: 1 },
      gogo: { title: 'Solo Leveling', mediaType: 'tv', season: 1, episode: 1 },
      anikoto: { title: 'Solo Leveling', mediaType: 'tv', season: 1, episode: 1 },
      animecube: { title: 'Against the Gods', mediaType: 'tv', season: 1, episode: 1 },
      '4khdhub': { title: 'Avengers Endgame', year: 2019, mediaType: 'movie' },
      hdhub_scraper: { title: 'Baahubali', year: 2015, mediaType: 'movie' },
      archiveorg: { title: 'Night of the Living Dead', year: 1968, mediaType: 'movie' },
      supercartoons: { title: 'Popeye', mediaType: 'movie' },
    };
    for (const ext of sources.js_extractors) {
      if (ext.enabled === false) continue;
      const sample = sampleBySource[ext.id];
      if (!sample) continue;
      const ctx = loadScraper(path.join(ROOT, ext.script_url), createQuickJsFetch());
      const streams = await ctx.scrape(sample);
      validateStreams(streams, ext.id);
      const subCount = streams.reduce((n, s) => n + ((s.subtitles && s.subtitles.length) || 0), 0);
      console.log(`[live] ${ext.id}: ${streams.length} streams, ${subCount} subtitle tracks valid`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
