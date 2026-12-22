var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'isaimini';

var DOMAINS_URL = 'https://backend-revised.mkdummy2025.workers.dev/api/v1/config/domains/sources';
var FALLBACK = 'https://moviesda37.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
var INDIAN_LANGS = { ta: 1, te: 1, hi: 1, ml: 1, kn: 1 };
var RES_TOKENS = { '1080p': 1, '720p': 1, '640x360': 1, '480p': 1, '360p': 1, '480x320': 1, '320x240': 1, sample: 1 };
var SUB_TOKENS = { original: 1, predvd: 1, hdrip: 1, 'web-dl': 1, webrip: 1, dubbed: 1, 'multi audio': 1, 'single part': 1 };
var BLACKLIST = { songs: 1, mp3: 1, bgm: 1, ringtone: 1, trailer: 1, 'video-songs': 1, telegram: 1, disclaimer: 1, 'a-z': 1, contact: 1, '#': 1, 'tamil-movies': 1, home: 1 };

var _base = null;

function _domain() {
  if (_base) return Promise.resolve(_base);
  return fetch(DOMAINS_URL, { headers: { 'User-Agent': UA } }).then(function (r) {
    if (!r || r.ok === false || (r.status && r.status >= 400)) throw new Error('HTTP');
    var j = {}; try { j = JSON.parse(r.body || '{}'); } catch (e) {}
    var raw = j.isaimini || j.moviesda || FALLBACK;
    _base = String(raw).replace(/\/+$/, '');
    return _base;
  }).catch(function () {
    _base = FALLBACK;
    return _base;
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

function _tokenSet(s) {
  var m = {};
  var arr = _tokens(s);
  for (var i = 0; i < arr.length; i++) m[arr[i]] = 1;
  return m;
}

function _hasBlacklisted(text, href) {
  var lowH = String(href || '').toLowerCase();
  var lowT = String(text || '').toLowerCase();
  for (var k in BLACKLIST) {
    if (lowH.indexOf(k) !== -1 || lowT.indexOf(k) !== -1) return true;
  }
  return false;
}

function _links(html, base) {
  var out = [];
  var re = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var href = m[1].trim();
    var text = htmlText(m[2]).trim();
    if (!href || !text) continue;
    out.push({ href: href, url: absUrl(href, base), text: text });
  }
  return out;
}

function _isSubset(needArr, hayMap) {
  for (var i = 0; i < needArr.length; i++) if (!hayMap[needArr[i]]) return false;
  return needArr.length > 0;
}

function _isMoviePage(html, alphaTokens) {
  if (!html || /Moviesda Trends/i.test(html)) return false;
  var h1m = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  var tm = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  var headMap = _tokenSet((h1m ? htmlText(h1m[1]) : '') + ' ' + (tm ? htmlText(tm[1]) : ''));
  for (var i = 0; i < alphaTokens.length; i++) if (headMap[alphaTokens[i]]) return true;
  return false;
}

function _baseTokens(title) {
  var basePart = String(title || '').replace(/\s*\(\d{4}\)\s*$/, '').split(/\s*(?::|\s[-–]\s)\s*/)[0].trim();
  return _tokens(basePart);
}

function _scoreLinks(html, base, targetTokens, baseTokens, alphaTokens, year) {
  var links = _links(html, base);
  var cands = [];
  var tMap = {};
  var bMap = {};
  for (var i = 0; i < targetTokens.length; i++) tMap[targetTokens[i]] = 1;
  for (var bi = 0; bi < baseTokens.length; bi++) bMap[baseTokens[bi]] = 1;
  for (var j = 0; j < links.length; j++) {
    var lk = links[j];
    var cleanPath = lk.url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    if (lk.url.indexOf('?') !== -1) continue;
    if (/^\/tamil-movies\//i.test(cleanPath) || /-movies\/?$/i.test(cleanPath)) continue;
    if (!/-(?:movie|web-series)\/?$/i.test(cleanPath)) continue;
    if (_hasBlacklisted(lk.text, lk.href)) continue;
    var lMap = _tokenSet(lk.text);
    var hasAlpha = alphaTokens.length === 0;
    for (var a = 0; a < alphaTokens.length; a++) if (lMap[alphaTokens[a]]) { hasAlpha = true; break; }
    if (!hasAlpha) continue;
    var ym = lk.text.match(/\b((?:19|20)\d{2})\b/);
    var linkYear = ym ? parseInt(ym[1], 10) : 0;
    var lKeys = Object.keys(lMap);
    var nonYearCount = 0;
    var overlap = 0;
    var baseOverlap = 0;
    for (var k = 0; k < lKeys.length; k++) {
      var key = lKeys[k];
      if (!/^(?:19|20)\d{2}$/.test(key)) nonYearCount++;
      if (tMap[key]) overlap++;
      if (bMap[key]) baseOverlap++;
    }
    if (overlap === 0 && baseOverlap === 0) continue;
    var isStrict = _isSubset(targetTokens, lMap);
    var isBaseStrict = baseTokens.length > 0 && _isSubset(baseTokens, lMap);
    var yearMatch = !!(year && linkYear && linkYear === year);
    var extra = Math.max(0, Math.min(nonYearCount - overlap, baseTokens.length ? (nonYearCount - baseOverlap) : nonYearCount));
    var isExact = (isStrict && nonYearCount === overlap) || (isBaseStrict && nonYearCount === baseOverlap && (!year || !linkYear || yearMatch));
    var linkPhrase = _tokens(lk.text.replace(/\(\s*(?:19|20)\d{2}\s*\)/g, '')).join(' ');
    var targetPhrase = targetTokens.join(' ');
    var basePhrase = baseTokens.join(' ');
    var phraseMatch = !!(linkPhrase && (linkPhrase === targetPhrase || (basePhrase && linkPhrase === basePhrase && (!year || !linkYear || yearMatch))));
    cands.push({
      url: lk.url,
      title: lk.text,
      phraseMatch: phraseMatch,
      isExact: isExact,
      isStrict: isStrict,
      isBaseStrict: isBaseStrict,
      yearMatch: yearMatch,
      linkYear: linkYear,
      overlap: overlap,
      extra: extra
    });
  }
  return cands;
}

function _maxPages(html) {
  var maxP = 1;
  var links = _links(html, FALLBACK);
  for (var i = 0; i < links.length; i++) {
    var t = links[i].text;
    if (/^\d+$/.test(t)) {
      var n = parseInt(t, 10);
      if (n > maxP) maxP = n;
    } else {
      var pm = t.toLowerCase().match(/page\s*(\d+)/);
      if (pm) {
        var pn = parseInt(pm[1], 10);
        if (pn > maxP) maxP = pn;
      }
    }
  }
  return maxP;
}

function _crawlDirectory(dirUrl, base, targetTokens, baseTokens, alphaTokens, year) {
  return _get(dirUrl, base + '/').then(function (html) {
    if (!html || /Moviesda Trends/i.test(html)) return [];
    var all = _scoreLinks(html, base, targetTokens, baseTokens, alphaTokens, year);
    for (var i = 0; i < all.length; i++) if (all[i].phraseMatch || (all[i].isExact && targetTokens.length <= 1)) return all;
    var maxP = _maxPages(html);
    if (maxP <= 1) return all;
    var pages = [];
    for (var p = 2; p <= maxP; p++) pages.push(p);
    var idx = 0;
    function nextBatch() {
      if (idx >= pages.length) return Promise.resolve(all);
      var batch = pages.slice(idx, idx + 4);
      idx += 4;
      return Promise.all(batch.map(function (pNum) {
        return _get(dirUrl + '?page=' + pNum, dirUrl);
      })).then(function (bodies) {
        var foundExact = false;
        for (var b = 0; b < bodies.length; b++) {
          if (!bodies[b]) continue;
          var cands = _scoreLinks(bodies[b], base, targetTokens, baseTokens, alphaTokens, year);
          for (var c = 0; c < cands.length; c++) {
            all.push(cands[c]);
            if (cands[c].phraseMatch || (cands[c].isExact && targetTokens.length <= 1)) foundExact = true;
          }
        }
        return foundExact ? all : nextBatch();
      });
    }
    return nextBatch();
  });
}

function _pickBest(cands) {
  if (!cands.length) return null;
  cands.sort(function (a, b) {
    if (a.phraseMatch !== b.phraseMatch) return a.phraseMatch ? -1 : 1;
    if (a.isExact !== b.isExact) return a.isExact ? -1 : 1;
    if (a.yearMatch !== b.yearMatch) return a.yearMatch ? -1 : 1;
    if (a.isStrict !== b.isStrict) return a.isStrict ? -1 : 1;
    if (a.isBaseStrict !== b.isBaseStrict) return a.isBaseStrict ? -1 : 1;
    if (a.extra !== b.extra) return a.extra - b.extra;
    if (b.overlap !== a.overlap) return b.overlap - a.overlap;
    return b.linkYear - a.linkYear;
  });
  return cands[0];
}

function _findMoviePage(base, title, year) {
  var targetTokens = _tokens(title);
  var baseTokens = _baseTokens(title);
  var checkTokens = baseTokens.length ? baseTokens : targetTokens;
  var alphaTokens = checkTokens.filter(function (t) { return !/^\d+$/.test(t); });
  var slug = targetTokens.join('-');
  var baseSlug = baseTokens.join('-');
  if (!slug || !year) return Promise.resolve(null);

  var guesses = [];
  var seenGuess = {};
  function addGuess(path) {
    var u = base + path;
    if (!seenGuess[u]) { seenGuess[u] = 1; guesses.push(u); }
  }
  addGuess('/' + slug + '-' + year + '-tamil-movie/');
  addGuess('/' + slug + '-' + year + '-movie/');
  addGuess('/' + slug + '-' + year + '-tamil-dubbed-movie/');
  if (baseSlug && baseSlug !== slug) {
    addGuess('/' + baseSlug + '-' + year + '-tamil-movie/');
    addGuess('/' + baseSlug + '-' + year + '-movie/');
    addGuess('/' + baseSlug + '-' + year + '-tamil-dubbed-movie/');
  }
  addGuess('/' + slug + '-tamil-movie/');
  addGuess('/' + slug + '-movie/');
  if (baseSlug && baseSlug !== slug) addGuess('/' + baseSlug + '-tamil-movie/');

  return Promise.all(guesses.map(function (u) {
    return _get(u, base + '/').then(function (html) { return { url: u, html: html }; });
  })).then(function (hits) {
    for (var i = 0; i < hits.length; i++) {
      if (_isMoviePage(hits[i].html, alphaTokens)) return hits[i];
    }
    var dirUrl = base + '/tamil-' + year + '-movies/';
    return _crawlDirectory(dirUrl, base, targetTokens, baseTokens, alphaTokens, year).then(function (cands) {
      var best = _pickBest(cands);
      return best ? { url: best.url, html: null } : null;
    });
  });
}

function _crawlMoviePage(url, base, targetTokens, depth, initialHtml) {
  if (depth > 3) return Promise.resolve([]);
  var p = initialHtml ? Promise.resolve(initialHtml) : _get(url, base + '/');
  return p.then(function (html) {
    if (!html) return [];
    var links = _links(html, base);
    var resolutions = [];
    var seenRes = {};
    var subfolders = [];
    var seenSub = {};
    for (var i = 0; i < links.length; i++) {
      var lk = links[i];
      if (_hasBlacklisted(lk.text, lk.href)) continue;
      var cMap = _tokenSet(lk.text + ' ' + lk.href);
      var isRes = false;
      for (var rk in RES_TOKENS) if (cMap[rk]) { isRes = true; break; }
      if (isRes) {
        if (!seenRes[lk.url]) {
          seenRes[lk.url] = 1;
          resolutions.push({ title: lk.text, url: lk.url });
        }
        continue;
      }
      var hasSubToken = _isSubset(targetTokens, cMap);
      if (!hasSubToken) for (var sk in SUB_TOKENS) if (cMap[sk]) { hasSubToken = true; break; }
      if (hasSubToken && lk.url !== url && !seenSub[lk.url]
        && !/\/movies\.php$/i.test(lk.href)
        && lk.href.indexOf('/tamil-movies/') === -1
        && lk.href.indexOf('-movies/') === -1) {
        seenSub[lk.url] = 1;
        subfolders.push(lk.url);
      }
    }
    if (resolutions.length) return resolutions;
    if (!subfolders.length) return [];
    return Promise.all(subfolders.slice(0, 4).map(function (sf) {
      return _crawlMoviePage(sf, base, targetTokens, depth + 1, null);
    })).then(function (nested) {
      var flat = [];
      var seen = {};
      for (var j = 0; j < nested.length; j++) {
        for (var k = 0; k < nested[j].length; k++) {
          var item = nested[j][k];
          if (!seen[item.url]) { seen[item.url] = 1; flat.push(item); }
        }
      }
      return flat;
    });
  });
}

function _qualityFromName(name) {
  var low = String(name || '').toLowerCase();
  if (low.indexOf('1080p') !== -1) return '1080p';
  if (low.indexOf('720p') !== -1) return '720p';
  if (low.indexOf('480p') !== -1) return '480p';
  if (low.indexOf('360p') !== -1 || low.indexOf('320') !== -1) return '360p';
  return 'HD';
}

function _findPhpLink(html, base) {
  var links = _links(html, base);
  for (var i = 0; i < links.length; i++) {
    if (links[i].url.indexOf('download.php') !== -1 || links[i].url.indexOf('open.php') !== -1) return links[i].url;
  }
  return null;
}

function _extractFromFileId(fileHref, fileId, quality, meta) {
  return _get(fileHref, '').then(function (fileHtml) {
    if (!fileHtml) return null;
    var direct = _findPhpLink(fileHtml, fileHref);
    if (direct) return direct;
    var links = _links(fileHtml, fileHref);
    var pageUrl = null;
    for (var i = 0; i < links.length; i++) {
      if (links[i].url.indexOf('download/page/') !== -1) { pageUrl = links[i].url; break; }
    }
    if (!pageUrl) return null;
    return _get(pageUrl, fileHref).then(function (pageHtml) {
      return pageHtml ? _findPhpLink(pageHtml, pageUrl) : null;
    });
  }).then(function (streamUrl) {
    if (streamUrl) return streamUrl;
    var playerUrl = 'https://play.onestream.today/stream/page/' + fileId;
    return _get(playerUrl, fileHref).then(function (pHtml) {
      if (!pHtml) return null;
      var sm = pHtml.match(/<source[^>]+src\s*=\s*["']([^"']+)["']/i);
      return sm ? sm[1].replace(/&amp;/g, '&') : null;
    });
  }).then(function (finalUrl) {
    if (!finalUrl) return null;
    var src = {
      url: finalUrl,
      quality: quality,
      container: 'mp4',
      isDirect: true,
      languages: ['Tamil'],
      headers: { 'User-Agent': UA },
      label: 'Isaimini ' + quality
    };
    if (meta && meta.filename) src.filename = meta.filename;
    if (meta && meta.size) src.size = meta.size;
    return src;
  });
}

function getInfo() {
  return {
    id: SOURCE_ID,
    name: 'Isaimini',
    lang: 'ta',
    baseUrl: FALLBACK,
    logo: FALLBACK + '/favicon.ico',
    type: 'movie',
    version: '1.0.0'
  };
}

function search(query, page, opts) {
  var q = String(query || '').trim();
  if (!q) return Promise.resolve([]);
  var year = (opts && opts.year) ? opts.year : null;
  return _domain().then(function (base) {
    return _findMoviePage(base, q, year).then(function (hit) {
      if (!hit) return [];
      return [{ id: hit.url, title: q, url: hit.url }];
    });
  });
}

function getDetail(idOrUrl, opts) {
  var title = (opts && opts.title) ? opts.title : '';
  return _domain().then(function (base) {
    var url = absUrl(idOrUrl, base);
    var targetTokens = _tokens(title || url.replace(/^https?:\/\/[^/]+/, '').replace(/-(?:tamil-)?(?:dubbed-)?movie.*$/i, '').replace(/-\d{4}$/, ''));
    return _crawlMoviePage(url, base, targetTokens, 0, opts && opts.html).then(function (resolutions) {
      var list = resolutions.length ? resolutions : [{ title: 'HD', url: url }];
      return {
        id: url,
        title: title || url,
        url: url,
        episodes: list.map(function (r, idx) {
          return { id: r.url, number: idx + 1, title: r.title, url: r.url };
        })
      };
    });
  });
}

function getVideoSources(episodeUrl, opts) {
  var resName = (opts && opts.title) ? opts.title : episodeUrl;
  return _domain().then(function (base) {
    var resUrl = absUrl(episodeUrl, base);
    return _get(resUrl, base + '/').then(function (html) {
      if (!html) return [];
      var links = _links(html, base);
      var dlPage = null;
      var dlName = null;
      for (var i = 0; i < links.length; i++) {
        if (links[i].href.indexOf('/download/') !== -1 || links[i].text.toLowerCase().indexOf('download') !== -1) {
          dlPage = links[i].url;
          dlName = links[i].text;
          break;
        }
      }
      if (!dlPage) return [];
      var sizeMatch = html.match(/File Size:\s*([0-9.]+\s*[GM]B)/i);
      var meta = { filename: dlName, size: sizeMatch ? sizeMatch[1] : null };
      return _get(dlPage, resUrl).then(function (dlHtml) {
        if (!dlHtml) return [];
        var dlLinks = _links(dlHtml, base);
        for (var j = 0; j < dlLinks.length; j++) {
          var fm = dlLinks[j].url.match(/download\/file\/(\d+)/);
          if (fm) {
            return _extractFromFileId(dlLinks[j].url, fm[1], _qualityFromName(resName), meta).then(function (src) {
              return src ? [src] : [];
            });
          }
        }
        return [];
      });
    });
  });
}

function scrape(media) {
  if (!media || !media.title || !media.year) return Promise.resolve([]);
  if (media.mediaType && media.mediaType !== 'movie') return Promise.resolve([]);
  var lang = media.originalLanguage ? String(media.originalLanguage).toLowerCase() : '';
  var countries = Array.isArray(media.originCountries) ? media.originCountries : [];
  if (lang && !INDIAN_LANGS[lang] && countries.indexOf('IN') === -1) return Promise.resolve([]);

  return _domain().then(function (base) {
    return _findMoviePage(base, media.title, media.year).then(function (hit) {
      if (!hit) return [];
      var targetTokens = _baseTokens(media.title);
      return _crawlMoviePage(hit.url, base, targetTokens, 0, hit.html).then(function (resolutions) {
        var list = resolutions.length ? resolutions : [{ title: 'HD', url: hit.url }];
        return Promise.all(list.map(function (r) {
          return getVideoSources(r.url, { title: r.title });
        })).then(function (groups) {
          var out = [];
          var seen = {};
          for (var i = 0; i < groups.length; i++) {
            for (var j = 0; j < groups[i].length; j++) {
              var s = groups[i][j];
              if (s && s.url && !seen[s.url]) { seen[s.url] = 1; out.push(s); }
            }
          }
          return out;
        });
      });
    });
  }).catch(function () { return []; });
}
