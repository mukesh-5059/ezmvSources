var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'vegamovies';

var DOMAINS_URL = 'https://backend-revised.mkdummy2025.workers.dev/api/v1/config/domains/sources';
var FALLBACK = 'https://vegamoviez.im';
var VCLOUD_FALLBACK = 'https://vcloud.fit';
var HUBCLOUD_FALLBACK = 'https://hubcloud.mov';
var GDFLIX_FALLBACK = 'https://new12.gdflix.io';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

var _dom = null;
function _domains() {
  if (_dom) return Promise.resolve(_dom);
  return fetch(DOMAINS_URL, { headers: { 'User-Agent': UA } }).then(function (r) {
    if (!r || r.ok === false || (r.status && r.status >= 400)) throw new Error('HTTP');
    var j = {}; try { j = JSON.parse(r.body || '{}'); } catch (e) {}
    _dom = {
      main: String(j.vegamovies || FALLBACK).replace(/\/+$/, ''),
      vcloud: String(j.vcloud || VCLOUD_FALLBACK).replace(/\/+$/, ''),
      hubcloud: String(j.hubcloud || HUBCLOUD_FALLBACK).replace(/\/+$/, ''),
      gdflix: String(j.gdflix || GDFLIX_FALLBACK).replace(/\/+$/, '')
    };
    return _dom;
  }).catch(function () {
    _dom = { main: FALLBACK, vcloud: VCLOUD_FALLBACK, hubcloud: HUBCLOUD_FALLBACK, gdflix: GDFLIX_FALLBACK };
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
    name: name || ('VegaMovies ' + (quality || 'HD')),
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

function _decodeVCloudUrl(html) {
  var m2 = html.match(/var\s+url\s*=\s*atob\(\s*atob\(\s*["']([^"']+)["']\s*\)\s*\)/i);
  if (m2) {
    try { return atob(atob(m2[1])); } catch (e) {}
  }
  var m1 = html.match(/var\s+url\s*=\s*atob\(\s*["']([^"']+)["']\s*\)/i);
  if (m1) {
    try { return atob(m1[1]); } catch (e) {}
  }
  var mr = html.match(/var\s+url\s*=\s*["'](https?:\/\/[^"']+)["']/i);
  return mr ? mr[1] : '';
}

function _serverListFromDoc(doc, pageUrl, title, size, q, pxl) {
  var btns = _links(doc, pageUrl).filter(function (l) {
    return /fsl|pixel|buzz|s3|10gb|r2\.cloudflarestorage/i.test(l.text + l.url) && !/telegram|t\.me|signup\.php/i.test(l.url + l.text);
  });
  return Promise.all(btns.slice(0, 6).map(function (b) {
    var low = b.text.toLowerCase();
    var tag = 'VegaMovies [' + (b.text.replace(/^download\s*/i, '').replace(/[\[\]]/g, '').trim() || 'Server') + ']';
    if (size) tag += ' [' + size + ']';
    if (q) tag += ' ' + q;
    if (low.indexOf('buzz') !== -1) {
      return fetch(b.url + '/download', { headers: { 'Referer': b.url, 'User-Agent': UA }, followRedirects: false })
        .then(function (r) { var h = r.headers || {}; var dl = h['hx-redirect'] || h['HX-Redirect'] || ''; return dl ? _src(dl, q, tag, size) : null; })
        .catch(function () { return null; });
    }
    if (low.indexOf('pixel') !== -1 || /pixeldra/i.test(b.url)) {
      var real = pxl || b.url;
      var orig = (real.match(/^(https?:\/\/[^/]+)/) || [])[1] || '';
      var fin = real.indexOf('download') !== -1 ? real : (orig + '/api/file/' + real.replace(/\/$/, '').split('/').pop() + '?download');
      return Promise.resolve(_src(fin, q, tag, size));
    }
    return Promise.resolve(_src(b.url, q, tag, size));
  })).then(function (arr) { return arr.filter(Boolean); });
}

function _resolveVCloud(url, fallbackQuality, d) {
  var target = url;
  return _get(target).then(function (html) {
    if (!html && d.vcloud) {
      target = target.replace(/^https?:\/\/[^/]+/i, d.vcloud);
      return _get(target).then(function (h2) { return { u: target, h: h2 }; });
    }
    return { u: target, h: html };
  }).then(function (res) {
    if (!res.h) return [];
    var decoded = _decodeVCloudUrl(res.h);
    var nextUrl = decoded || (res.h.match(/id=["']download["'][^>]*href=["']([^"']+)["']/i) || [])[1] || '';
    if (!nextUrl) return _serverListFromDoc(res.h, res.u, '', null, fallbackQuality, '');
    var absNext = absUrl(nextUrl, res.u);
    return _get(absNext, res.u).then(function (doc) {
      if (!doc) return [];
      var title = htmlText((doc.match(/<div class=["']card-header[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) || doc.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
      if (/\bsample\b|post[-. ]?credit|\btrailer\b/i.test(title)) return [];
      var size = htmlText((doc.match(/id=["']size["'][^>]*>([\s\S]*?)<\//i) || [])[1] || '') || _sizeFromText(title);
      var q = _quality(title) || fallbackQuality;
      var pxl = (doc.match(/var\s+pxl\s*=\s*["']([^"']+)["']/) || [])[1] || '';
      return _serverListFromDoc(doc, absNext, title, size, q, pxl);
    });
  });
}

function _resolveGdFlix(url, fallbackQuality, d) {
  var target = url;
  return _get(target).then(function (html) {
    if (!html && d.gdflix) {
      target = target.replace(/^https?:\/\/[^/]+/i, d.gdflix);
      return _get(target).then(function (h2) { return { u: target, h: h2 }; });
    }
    return { u: target, h: html };
  }).then(function (res) {
    if (!res.h) return [];
    var og = (res.h.match(/property=["']og:description["'][^>]*content=["']([^"']+)["']/i) || [])[1] || '';
    var q = _quality(og) || fallbackQuality;
    var size = _sizeFromText(og) || _sizeFromText(res.h);
    var links = _links(res.h, res.u);
    var out = [];
    for (var i = 0; i < links.length; i++) {
      var lk = links[i];
      if (/instant\s*dl|instadl/i.test(lk.text + lk.url)) {
        out.push(_src(lk.url, q, 'VegaMovies [GDFlix Instant]' + (size ? ' [' + size + ']' : '') + (q ? ' ' + q : ''), size));
      } else if (/pixeldra/i.test(lk.url)) {
        var b = (lk.url.match(/^(https?:\/\/[^/]+)/) || [])[1] || '';
        var pid = lk.url.replace(/\/$/, '').split('/').pop();
        out.push(_src(b + '/api/file/' + pid + '?download', q, 'VegaMovies [PixelDrain]' + (size ? ' [' + size + ']' : '') + (q ? ' ' + q : ''), size));
      }
    }
    return out.filter(Boolean);
  });
}

function _resolveHoster(url, fallbackQuality, d) {
  if (/vcloud|hubcloud/i.test(url)) return _resolveVCloud(url, fallbackQuality, d);
  if (/gdflix|fastdlserver/i.test(url)) return _resolveGdFlix(url, fallbackQuality, d);
  return Promise.resolve([]);
}

function _qualityBefore(html, index) {
  var pre = html.slice(Math.max(0, index - 350), index);
  var matches = pre.match(/\b(2160p|4k|1080p|720p|480p|360p)\b/gi);
  if (!matches || !matches.length) return null;
  var last = matches[matches.length - 1].toLowerCase();
  return last === '4k' ? '2160p' : last;
}

function _extractNexdriveLinks(html, base, mediaType, episode) {
  var heads = [], hm, hre = /\b(?:episode|ep)\s*0*(\d{1,3})\b/gi;
  while ((hm = hre.exec(html)) !== null) heads.push({ idx: hm.index, e: parseInt(hm[1], 10) });
  var links = _links(html, base);
  var out = [], seen = {};
  for (var i = 0; i < links.length; i++) {
    var lk = links[i];
    if (!/vcloud|hubcloud|gdflix/i.test(lk.url)) continue;
    if (mediaType === 'tv' && heads.length) {
      var ep = 0;
      for (var j = 0; j < heads.length; j++) { if (heads[j].idx < lk.index) ep = heads[j].e; else break; }
      if (ep !== Number(episode)) continue;
    }
    if (!seen[lk.url]) { seen[lk.url] = 1; out.push(lk.url); }
  }
  return out;
}

function search(query, page, opts) {
  return _domains().then(function (d) {
    var imdbId = (opts && opts.imdbId) ? String(opts.imdbId).trim() : (/^tt\d{5,}$/i.test(String(query || '').trim()) ? String(query).trim() : '');
    if (!imdbId) return [];
    var u = d.main + '/ts-search.php?q=' + encodeURIComponent(imdbId);
    return _get(u, d.main + '/search.html').then(function (body) {
      var j = null; try { j = JSON.parse(body || 'null'); } catch (e) {}
      var hits = (j && j.hits) || [];
      var out = [];
      for (var i = 0; i < hits.length; i++) {
        var doc = (hits[i] && hits[i].document) || {};
        if (!doc.imdb_id || String(doc.imdb_id).toLowerCase() !== imdbId.toLowerCase()) continue;
        if (!doc.permalink) continue;
        out.push({
          id: absUrl(doc.permalink, d.main),
          title: htmlText(doc.post_title || ''),
          imdbId: doc.imdb_id,
          url: absUrl(doc.permalink, d.main)
        });
      }
      return out;
    });
  });
}

function _pickCard(hits, title, mediaType, season, year) {
  var pool = hits.filter(function (c) { return _matchesTitle(c.title, title); });
  if (!pool.length) return null;
  if (mediaType === 'tv' && season) {
    var sRe = new RegExp('\\b(?:season|s)[-\\s]*0*' + season + '\\b', 'i');
    var anySRe = /\b(?:season|s)[-\s]*0*\d+\b/i;
    for (var i = 0; i < pool.length; i++) if (sRe.test(pool[i].title + ' ' + pool[i].url)) return pool[i];
    if (Number(season) === 1) {
      for (var j = 0; j < pool.length; j++) if (!anySRe.test(pool[j].title + ' ' + pool[j].url)) return pool[j];
    }
    return null;
  }
  var movies = pool.filter(function (c) { return !/\b(?:season|s)[-\s]*0*\d+\b/i.test(c.title + ' ' + c.url); });
  if (!movies.length) return null;
  if (year) {
    for (var k = 0; k < movies.length; k++) if ((movies[k].title + ' ' + movies[k].url).indexOf(String(year)) !== -1) return movies[k];
  }
  return movies[0];
}

function getInfo() {
  return { id: SOURCE_ID, name: 'VegaMovies', lang: 'hi', baseUrl: FALLBACK, type: 'movie', version: '1.0.0' };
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

    var postLinks = _links(html, card.url).filter(function (l) {
      if (/\bbatch\b|\bzip\b|sample|trailer/i.test(l.text)) return false;
      return /nexdrive\.|vcloud\.|hubcloud\.|gdflix\./i.test(l.url);
    });
    var seenPost = {};
    var targets = [];
    for (var i = 0; i < postLinks.length; i++) {
      if (!seenPost[postLinks[i].url]) {
        seenPost[postLinks[i].url] = 1;
        targets.push({ url: postLinks[i].url, q: _quality(postLinks[i].text) || _qualityBefore(html, postLinks[i].index) });
      }
    }

    var hostQueue = [];
    var expanded = await Promise.all(targets.slice(0, 6).map(function (t) {
      if (/nexdrive\./i.test(t.url)) {
        return _get(t.url, card.url).then(function (nh) {
          if (!nh) return [];
          return _extractNexdriveLinks(nh, t.url, mediaType, episode).map(function (u) {
            return { url: u, q: t.q };
          });
        });
      }
      return Promise.resolve([t]);
    }));
    for (var x = 0; x < expanded.length; x++) hostQueue = hostQueue.concat(expanded[x]);

    var resolved = await Promise.all(hostQueue.slice(0, 10).map(function (h) {
      return _resolveHoster(h.url, h.q, d);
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
