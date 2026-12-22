var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'bollyflix';

var DOMAINS_URL = 'https://backend-revised.mkdummy2025.workers.dev/api/v1/config/domains/sources';
var FALLBACK = 'https://new1.bollyflix.tours';
var GDFLIX_FALLBACK = 'https://new12.gdflix.io';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

var _dom = null;
function _domains() {
  if (_dom) return Promise.resolve(_dom);
  return fetch(DOMAINS_URL, { headers: { 'User-Agent': UA } }).then(function (r) {
    if (!r || r.ok === false || (r.status && r.status >= 400)) throw new Error('HTTP');
    var j = {}; try { j = JSON.parse(r.body || '{}'); } catch (e) {}
    _dom = {
      main: String(j.bollyflix || FALLBACK).replace(/\/+$/, ''),
      gdflix: String(j.gdflix || GDFLIX_FALLBACK).replace(/\/+$/, '')
    };
    return _dom;
  }).catch(function () {
    _dom = { main: FALLBACK, gdflix: GDFLIX_FALLBACK };
    return _dom;
  });
}

function _get(url, ref) {
  var h = { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' };
  if (ref) h.Referer = ref;
  return fetch(url, { headers: h }).then(function (r) {
    if (!r || r.status >= 400) return '';
    return r.body || '';
  }).catch(function () { return ''; });
}

function _tokens(s) {
  return String(s || '').toLowerCase().match(/[a-z0-9]+/g) || [];
}

function _matchesTitle(docTitle, queryTitle) {
  var need = _tokens(queryTitle);
  if (!need.length) return true;
  var haveArr = _tokens(docTitle);
  var have = {};
  for (var i = 0; i < haveArr.length; i++) have[haveArr[i]] = 1;
  var hits = 0;
  for (var j = 0; j < need.length; j++) if (have[need[j]]) hits++;
  return hits >= Math.ceil(need.length * 0.6);
}

function _quality(str) {
  var m = String(str || '').match(/\b(2160p|4k|1080p|720p|480p|360p)\b/i);
  if (!m) return null;
  return m[1].toLowerCase() === '4k' ? '2160p' : m[1].toLowerCase();
}

function _sizeFromText(str) {
  var m = String(str || '').match(/(\d+(?:\.\d+)?\s*(?:GB|MB))/i);
  return m ? m[1] : null;
}

function _src(url, quality, name, size) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  var o = {
    url: url,
    quality: quality || 'HD',
    name: name || ('BollyFlix ' + (quality || 'HD')),
    headers: { 'User-Agent': UA }
  };
  if (size) o.size = size;
  return o;
}

function _links(html, base) {
  var out = [], m, re = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  while ((m = re.exec(String(html || ''))) !== null) {
    var href = m[1].replace(/&amp;/g, '&').trim();
    if (!href || href.charAt(0) === '#' || /^javascript:/i.test(href)) continue;
    out.push({ href: href, url: absUrl(href, base), text: htmlText(m[2]).replace(/\s+/g, ' ').trim(), index: m.index });
  }
  return out;
}

function _cards(html, main) {
  var out = [], seen = {};
  var parts = String(html || '').split(/<article\b/i);
  for (var i = 1; i < parts.length; i++) {
    var seg = parts[i].split(/<\/article>/i)[0];
    var hm = seg.match(/<h[23][^>]*>\s*<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i) ||
             seg.match(/<a[^>]+href=["']([^"']+)["'][^>]*title=["']([^"']+)["']/i);
    if (!hm) continue;
    var url = absUrl(hm[1], main);
    if (seen[url]) continue;
    seen[url] = 1;
    out.push({ id: url, title: htmlText(hm[2]), url: url });
  }
  return out;
}

function _resolveGdFlix(url, fallbackQuality, d) {
  var target = url;
  return _get(target).then(function (html) {
    if (!html && d.gdflix && /gdflix/i.test(target)) {
      target = target.replace(/^https?:\/\/[^/]+/i, d.gdflix);
      return _get(target).then(function (h2) { return { u: target, h: h2 }; });
    }
    return { u: target, h: html };
  }).then(function (res) {
    if (!res.h) return [];
    var og = (res.h.match(/property=["']og:description["'][^>]*content=["']([^"']+)["']/i) || [])[1] || '';
    var title = (res.h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || og;
    var q = _quality(og + ' ' + title) || fallbackQuality;
    var size = _sizeFromText(og) || _sizeFromText(res.h);
    var links = _links(res.h, res.u);
    var out = [];
    for (var i = 0; i < links.length; i++) {
      var lk = links[i];
      if (/instant\s*dl|instadl/i.test(lk.text + lk.url)) {
        out.push(_src(lk.url, q, 'BollyFlix [GDFlix Instant]' + (size ? ' [' + size + ']' : '') + (q ? ' ' + q : ''), size));
      } else if (/pixeldra/i.test(lk.url)) {
        var b = (lk.url.match(/^(https?:\/\/[^/]+)/) || [])[1] || '';
        var pid = lk.url.replace(/\/$/, '').split('/').pop();
        out.push(_src(b + '/api/file/' + pid + '?download', q, 'BollyFlix [PixelDrain]' + (size ? ' [' + size + ']' : '') + (q ? ' ' + q : ''), size));
      }
    }
    return out.filter(Boolean);
  });
}

function search(query, page, opts) {
  return _domains().then(function (d) {
    var q = (opts && opts.imdbId) ? String(opts.imdbId).trim() : String(query || '').trim();
    if (!q) return [];
    return _get(d.main + '/?s=' + encodeURIComponent(q), d.main + '/').then(function (html) {
      return _cards(html, d.main);
    });
  });
}

function _pickCard(hits, title, mediaType, season, year) {
  var pool = hits.filter(function (c) { return _matchesTitle(c.title, title); });
  if (!pool.length) return null;
  if (mediaType === 'tv' && season) {
    var sRe = new RegExp('\\b(?:season|s)[-\\s]*0*' + season + '\\b', 'i');
    var rangeRe = /season\s*0*(\d+)\s*[-–]\s*0*(\d+)/i;
    for (var i = 0; i < pool.length; i++) {
      var t = pool[i].title + ' ' + pool[i].url;
      if (sRe.test(t)) return pool[i];
      var rm = t.match(rangeRe);
      if (rm && Number(season) >= parseInt(rm[1], 10) && Number(season) <= parseInt(rm[2], 10)) return pool[i];
    }
    if (Number(season) === 1) {
      var anySRe = /\b(?:season|s)[-\s]*0*\d+\b/i;
      for (var j = 0; j < pool.length; j++) if (!anySRe.test(pool[j].title + ' ' + pool[j].url)) return pool[j];
    }
    return null;
  }
  var movies = pool.filter(function (c) { return !/\b(?:season|s)[-\s]*0*\d+\b|web[- ]?series/i.test(c.title + ' ' + c.url); });
  if (!movies.length) return null;
  if (year) {
    for (var k = 0; k < movies.length; k++) if ((movies[k].title + ' ' + movies[k].url).indexOf(String(year)) !== -1) return movies[k];
  }
  return movies[0];
}

function _headingBefore(html, index) {
  var pre = html.slice(Math.max(0, index - 400), index);
  var headings = pre.match(/<h[345][^>]*>[\s\S]*?<\/h[345]>/gi);
  return headings && headings.length ? htmlText(headings[headings.length - 1]) : htmlText(pre);
}

function getInfo() {
  return { id: SOURCE_ID, name: 'BollyFlix', lang: 'hi', baseUrl: FALLBACK, type: 'movie', version: '1.0.0' };
}

async function scrape(media) {
  try {
    var imdbId = (media && media.imdbId) ? String(media.imdbId).trim() : '';
    if (!/^tt\d{5,}$/i.test(imdbId)) return [];
    var mediaType = (media && media.mediaType) ? String(media.mediaType).toLowerCase() : 'movie';
    var season = (media && media.season) || 1;
    var episode = (media && media.episode) || 1;
    var d = await _domains();
    var hits = await search(imdbId, 1, { imdbId: imdbId });
    var card = _pickCard(hits, media.title || '', mediaType, season, media.year);
    if (!card) return [];

    var html = await _get(card.url, d.main + '/');
    if (!html) return [];

    var body = html.split(/<footer|id=["']comments/i)[0];
    var postLinks = _links(body, card.url);
    var targets = [];
    var seen = {};
    if (mediaType === 'tv') {
      var sRe = new RegExp('\\b(?:season|s)[-\\s]*0*' + season + '\\b', 'i');
      var anySRe = /\b(?:season|s)[-\s]*0*\d+\b/i;
      for (var i = 0; i < postLinks.length; i++) {
        var lk = postLinks[i];
        if (!/fxlinks|fastdlserver|gdflix/i.test(lk.url)) continue;
        if (/zip|batch/i.test(lk.text)) continue;
        var head = _headingBefore(body, lk.index);
        if (anySRe.test(head) && !sRe.test(head)) continue;
        if (!seen[lk.url]) { seen[lk.url] = 1; targets.push({ url: lk.url, q: _quality(head + ' ' + lk.text) }); }
      }
    } else {
      for (var j = 0; j < postLinks.length; j++) {
        var ml = postLinks[j];
        if (!/fastdlserver|gdflix/i.test(ml.url)) continue;
        if (/zip|batch|sample/i.test(ml.text)) continue;
        var mHead = _headingBefore(body, ml.index);
        if (!seen[ml.url]) { seen[ml.url] = 1; targets.push({ url: ml.url, q: _quality(mHead + ' ' + ml.text) }); }
      }
    }

    var hostQueue = [];
    var epRe = new RegExp('\\b(?:episode|epi|ep)\\s*[-.:]*\\s*0*' + episode + '\\b', 'i');
    var expanded = await Promise.all(targets.slice(0, 6).map(function (t) {
      if (/fxlinks\./i.test(t.url)) {
        return _get(t.url, card.url).then(function (fxHtml) {
          if (!fxHtml) return [];
          var fxLinks = _links(fxHtml, t.url);
          var matched = [];
          for (var k = 0; k < fxLinks.length; k++) {
            var fl = fxLinks[k];
            if (/zip|batch/i.test(fl.text)) continue;
            if (/fastdlserver|gdflix/i.test(fl.url) && epRe.test(fl.text)) {
              matched.push({ url: fl.url, q: t.q || _quality(fl.text) });
            }
          }
          return matched;
        });
      }
      return Promise.resolve([t]);
    }));
    for (var x = 0; x < expanded.length; x++) hostQueue = hostQueue.concat(expanded[x]);

    var resolved = await Promise.all(hostQueue.slice(0, 8).map(function (h) {
      return _resolveGdFlix(h.url, h.q, d);
    }));
    var out = [], seenOut = {};
    for (var r = 0; r < resolved.length; r++) {
      for (var s = 0; s < resolved[r].length; s++) {
        var item = resolved[r][s];
        if (item && item.url && !seenOut[item.url]) { seenOut[item.url] = 1; out.push(item); }
      }
    }
    return out;
  } catch (e) {
    return [];
  }
}
