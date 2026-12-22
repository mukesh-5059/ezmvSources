var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'isaidub';

var DOMAINS_URL = 'https://backend-revised.mkdummy2025.workers.dev/api/v1/config/domains/sources';
var FALLBACK = 'https://isaidubmovies.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
var RES_TOKENS = { '1080p': 1, '720p': 1, '640x360': 1, '480p': 1, '360p': 1, '480x320': 1, '320x240': 1, sample: 1 };
var SUB_TOKENS = { original: 1, predvd: 1, hdrip: 1, 'web-dl': 1, webrip: 1, dubbed: 1, 'multi audio': 1, 'single part': 1, season: 1 };
var BLACKLIST = { songs: 1, mp3: 1, bgm: 1, ringtone: 1, trailer: 1, 'video-songs': 1, telegram: 1, disclaimer: 1, 'a-z': 1, contact: 1, '#': 1, 'dubbed-movies': 1, 'yearly-dubbed': 1, 'genres-dubbed': 1, 'chinese-dubbed': 1, 'movies-in-english': 1, 'movies-collections': 1, 'movies-download': 1, 'recent-updates': 1, home: 1, dmca: 1 };

var _base = null;

function _domain() {
  if (_base) return Promise.resolve(_base);
  return fetch(DOMAINS_URL, { headers: { 'User-Agent': UA } }).then(function (r) {
    if (!r || r.ok === false || (r.status && r.status >= 400)) throw new Error('HTTP');
    var j = {}; try { j = JSON.parse(r.body || '{}'); } catch (e) {}
    var raw = j.isaidub || j.isaiidub || FALLBACK;
    _base = String(raw).replace(/\/+$/, '');
    return _base;
  }).catch(function () {
    _base = FALLBACK;
    return _base;
  });
}

function _get(url, ref, retries) {
  var h = { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' };
  if (ref) h.Referer = ref;
  var left = typeof retries === 'number' ? retries : 1;
  return fetch(url, { headers: h }).then(function (r) {
    if (r && (r.status === 429 || r.status >= 500) && left > 0) {
      return new Promise(function (res) { setTimeout(res, 250); }).then(function () { return _get(url, ref, left - 1); });
    }
    if (!r || r.status >= 400) return '';
    return r.body || '';
  }).catch(function () {
    if (left > 0) return new Promise(function (res) { setTimeout(res, 250); }).then(function () { return _get(url, ref, left - 1); });
    return '';
  });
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
    var href = m[1].replace(/&amp;/g, '&').trim();
    var text = htmlText(m[2]).replace(/\s+/g, ' ').trim();
    if (!href || href.charAt(0) === '#' || /^javascript:/i.test(href)) continue;
    out.push({ href: href, url: absUrl(href, base), text: text, index: m.index });
  }
  return out;
}

function _isSubset(need, haveMap) {
  for (var i = 0; i < need.length; i++) if (!haveMap[need[i]]) return false;
  return true;
}

function _isTitlePage(html, alphaTokens) {
  if (!html || /isaiDub Trends/i.test(html)) return false;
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
    if (!/^\/movie\/[^/]+\/?$/i.test(cleanPath)) continue;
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
  var totalSpan = html.match(/<span[^>]*id=["']totalPages["'][^>]*>(\d+)<\/span>/i);
  if (totalSpan) maxP = Math.max(maxP, parseInt(totalSpan[1], 10));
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

function _crawlDirectory(dirUrl, base, targetTokens, baseTokens, alphaTokens, year, pageFmt) {
  return _get(dirUrl, base + '/').then(function (html) {
    if (!html || /isaiDub Trends/i.test(html)) return [];
    var all = _scoreLinks(html, base, targetTokens, baseTokens, alphaTokens, year);
    for (var i = 0; i < all.length; i++) if (all[i].phraseMatch || (all[i].isExact && targetTokens.length <= 1)) return all;
    var maxP = Math.min(_maxPages(html), 25);
    if (maxP <= 1) return all;
    var pages = [];
    for (var p = 2; p <= maxP; p++) pages.push(p);
    var idx = 0;
    function nextBatch() {
      if (idx >= pages.length) return Promise.resolve(all);
      var batch = pages.slice(idx, idx + 4);
      idx += 4;
      return Promise.all(batch.map(function (pNum) {
        return _get(pageFmt(dirUrl, pNum), dirUrl);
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
    if (a.phraseMatch !== b.phraseMatch) return b.phraseMatch ? 1 : -1;
    if (a.isExact !== b.isExact) return b.isExact ? 1 : -1;
    if (a.yearMatch !== b.yearMatch) return b.yearMatch ? 1 : -1;
    if (a.isStrict !== b.isStrict) return b.isStrict ? 1 : -1;
    if (a.isBaseStrict !== b.isBaseStrict) return b.isBaseStrict ? 1 : -1;
    if (a.extra !== b.extra) return a.extra - b.extra;
    if (a.overlap !== b.overlap) return b.overlap - a.overlap;
    return b.linkYear - a.linkYear;
  });
  return cands[0];
}

function _queryPageFmt(dirUrl, pNum) {
  return dirUrl + '?get-page=' + pNum;
}

function _pathPageFmt(dirUrl, pNum) {
  return dirUrl.replace(/\/+$/, '') + '/' + pNum;
}

function _findTitlePage(base, title, year, mediaType) {
  var targetTokens = _tokens(title);
  var baseTokens = _baseTokens(title);
  var checkTokens = baseTokens.length ? baseTokens : targetTokens;
  var alphaTokens = checkTokens.filter(function (t) { return !/^\d+$/.test(t); });
  var slug = targetTokens.join('-');
  var baseSlug = baseTokens.join('-');
  if (!slug) return Promise.resolve(null);

  var isTv = mediaType === 'tv';
  var guesses = [];
  var seenGuess = {};
  function addGuess(path) {
    var u = base + path;
    if (!seenGuess[u]) { seenGuess[u] = 1; guesses.push(u); }
  }
  if (isTv) {
    if (year) {
      addGuess('/movie/' + slug + '-' + year + '-tamil-dubbed-web-series/');
      if (baseSlug && baseSlug !== slug) addGuess('/movie/' + baseSlug + '-' + year + '-tamil-dubbed-web-series/');
    }
    addGuess('/movie/' + slug + '-tamil-dubbed-web-series/');
    if (baseSlug && baseSlug !== slug) addGuess('/movie/' + baseSlug + '-tamil-dubbed-web-series/');
  } else {
    if (year) {
      addGuess('/movie/' + slug + '-' + year + '-tamil-dubbed-movie/');
      addGuess('/movie/' + slug + '-' + year + '-english-tamil-dubbed-movie/');
      if (baseSlug && baseSlug !== slug) {
        addGuess('/movie/' + baseSlug + '-' + year + '-tamil-dubbed-movie/');
        addGuess('/movie/' + baseSlug + '-' + year + '-english-tamil-dubbed-movie/');
      }
    }
    addGuess('/movie/' + slug + '-tamil-dubbed-movie/');
    if (baseSlug && baseSlug !== slug) addGuess('/movie/' + baseSlug + '-tamil-dubbed-movie/');
  }

  function probeOne(u) {
    return _get(u, base + '/').then(function (html) {
      return _isTitlePage(html, alphaTokens) ? { url: u, html: html } : null;
    });
  }

  return probeOne(guesses[0]).then(function (firstHit) {
    if (firstHit) return firstHit;
    if (guesses.length <= 1) return null;
    return Promise.all(guesses.slice(1).map(probeOne)).then(function (hits) {
      for (var i = 0; i < hits.length; i++) if (hits[i]) return hits[i];
      return null;
    });
  }).then(function (hit) {
    if (hit) return hit;
    var dirs = [];
    if (year) dirs.push({ url: base + '/tamil-' + year + '-dubbed-movies/', fmt: _queryPageFmt });
    if (isTv) dirs.push({ url: base + '/tamil-dubbed-web-series/', fmt: _queryPageFmt });
    var firstChar = slug.charAt(0);
    if (/^[a-z]$/.test(firstChar)) dirs.push({ url: base + '/tamil-atoz-dubbed-movies/' + firstChar, fmt: _pathPageFmt });

    var dIdx = 0;
    function nextDir() {
      if (dIdx >= dirs.length) return Promise.resolve(null);
      var d = dirs[dIdx++];
      return _crawlDirectory(d.url, base, targetTokens, baseTokens, alphaTokens, year, d.fmt).then(function (cands) {
        var best = _pickBest(cands);
        if (best) return { url: best.url, html: null };
        return nextDir();
      });
    }
    return nextDir();
  });
}

function _matchesSeason(text, href, season) {
  if (!season) return true;
  var s = parseInt(season, 10);
  if (isNaN(s)) return true;
  var combined = String(text || '') + ' ' + String(href || '');
  var hasAnySeason = /\b(?:season|s)[-\s]*0*\d+\b/i.test(combined);
  if (!hasAnySeason) return true;
  var re = new RegExp('\\b(?:season|s)[-\\s]*0*' + s + '\\b', 'i');
  return re.test(combined);
}

function _crawlTitlePage(url, base, targetTokens, season, depth, initialHtml) {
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
      if (lk.href.indexOf('/download/') !== -1) {
        if (!seenRes[url]) { seenRes[url] = 1; resolutions.push({ title: 'HD', url: url }); }
        continue;
      }
      var cleanPath = lk.url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
      if (!/^\/movie\/[^/]+\/?$/i.test(cleanPath)) continue;
      if (!_matchesSeason(lk.text, lk.href, season)) continue;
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
      var isSub = _isSubset(targetTokens, cMap);
      if (!isSub) {
        for (var sk in SUB_TOKENS) if (cMap[sk]) { isSub = true; break; }
      }
      if (isSub && !seenSub[lk.url] && lk.url !== url) {
        seenSub[lk.url] = 1;
        subfolders.push(lk.url);
      }
    }
    if (resolutions.length) return resolutions;
    if (!subfolders.length) return [];
    return Promise.all(subfolders.slice(0, 4).map(function (subUrl) {
      return _crawlTitlePage(subUrl, base, targetTokens, season, depth + 1, null);
    })).then(function (groups) {
      var merged = [];
      var seen = {};
      for (var g = 0; g < groups.length; g++) {
        for (var k = 0; k < groups[g].length; k++) {
          if (!seen[groups[g][k].url]) {
            seen[groups[g][k].url] = 1;
            merged.push(groups[g][k]);
          }
        }
      }
      return merged;
    });
  });
}

function _qualityFromName(name) {
  var low = String(name || '').toLowerCase();
  if (low.indexOf('1080p') !== -1) return '1080p';
  if (low.indexOf('720p') !== -1) return '720p';
  if (low.indexOf('480p') !== -1) return '480p';
  if (low.indexOf('360p') !== -1 || low.indexOf('640x360') !== -1 || low.indexOf('480x320') !== -1) return '360p';
  return 'HD';
}

function _findPhpLink(html, base) {
  var links = _links(html, base);
  for (var i = 0; i < links.length; i++) {
    if (links[i].url.indexOf('download.php') !== -1 || links[i].url.indexOf('open.php') !== -1) return links[i].url;
  }
  return null;
}

function _findUrlMatch(links, re) {
  for (var i = 0; i < links.length; i++) {
    if (re.test(links[i].url)) return links[i].url;
  }
  return null;
}

function _extractFromPlayer(playerUrl, ref) {
  return _get(playerUrl, ref).then(function (pHtml) {
    if (!pHtml) return null;
    var sm = pHtml.match(/<source[^>]+src\s*=\s*["']([^"']+)["']/i);
    return sm ? sm[1].replace(/&amp;/g, '&') : null;
  });
}

function _extractFromFileId(startUrl, fileId, quality, meta) {
  return _get(startUrl, '').then(function (html) {
    if (!html) return null;
    var direct = _findPhpLink(html, startUrl);
    if (direct) return direct;
    var links = _links(html, startUrl);
    var viewUrl = _findUrlMatch(links, /\/download\/view\/\d+/i);
    var fileUrl = _findUrlMatch(links, /\/download\/file\/\d+/i);
    var pageUrl = _findUrlMatch(links, /\/download\/page\/\d+/i);
    var nextUrl = viewUrl || fileUrl || pageUrl;
    if (!nextUrl || nextUrl === startUrl) return null;
    return _get(nextUrl, startUrl).then(function (nextHtml) {
      if (!nextHtml) return null;
      var php = _findPhpLink(nextHtml, nextUrl);
      if (php) return php;
      var nextLinks = _links(nextHtml, nextUrl);
      var deepFile = _findUrlMatch(nextLinks, /\/download\/file\/\d+/i);
      if (deepFile && deepFile !== nextUrl) {
        return _get(deepFile, nextUrl).then(function (fHtml) {
          if (!fHtml) return null;
          var dPhp = _findPhpLink(fHtml, deepFile);
          if (dPhp) return dPhp;
          var playerUrl = _findUrlMatch(_links(fHtml, deepFile), /onestream\.today\/stream\//i);
          return playerUrl ? _extractFromPlayer(playerUrl, deepFile) : null;
        });
      }
      var playerUrl = _findUrlMatch(nextLinks, /onestream\.today\/stream\//i);
      return playerUrl ? _extractFromPlayer(playerUrl, nextUrl) : null;
    });
  }).then(function (streamUrl) {
    if (streamUrl) return streamUrl;
    if (!fileId) return null;
    return _extractFromPlayer('https://dub.onestream.today/stream/video/' + fileId, startUrl).then(function (u) {
      return u || _extractFromPlayer('https://play.onestream.today/stream/page/' + fileId, startUrl);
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
      label: 'IsaiDub ' + quality
    };
    if (meta && meta.filename) src.filename = meta.filename;
    if (meta && meta.size) src.size = meta.size;
    return src;
  });
}

function getInfo() {
  return {
    id: SOURCE_ID,
    name: 'isaiDub',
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
  var mediaType = (opts && opts.mediaType) ? opts.mediaType : 'movie';
  return _domain().then(function (base) {
    return _findTitlePage(base, q, year, mediaType).then(function (hit) {
      if (!hit) return [];
      return [{ id: hit.url, title: q, url: hit.url }];
    });
  });
}

function getDetail(idOrUrl, opts) {
  var title = (opts && opts.title) ? opts.title : '';
  var season = (opts && opts.season) ? opts.season : null;
  return _domain().then(function (base) {
    var url = absUrl(idOrUrl, base);
    var targetTokens = _tokens(title || url.replace(/^https?:\/\/[^/]+/, '').replace(/^\/movie\//, '').replace(/-(?:tamil-)?(?:dubbed-)?(?:movie|web-series).*$/i, '').replace(/-\d{4}$/, ''));
    return _crawlTitlePage(url, base, targetTokens, season, 0, opts && opts.html).then(function (resolutions) {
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

function _matchesEpisode(text, ep) {
  if (!ep) return true;
  var n = parseInt(ep, 10);
  if (isNaN(n)) return true;
  var re = new RegExp('(?:\\bepi(?:sode)?|\\bep|\\be)\\s*[-.:]*\\s*0*' + n + '\\b', 'i');
  return re.test(String(text || ''));
}

function _extractSizeNear(html, index) {
  var slice = html.slice(index, index + 500);
  var m = slice.match(/File Size:\s*([0-9.]+\s*[GM]B)/i);
  if (m) return m[1];
  var fallback = html.match(/File Size:\s*([0-9.]+\s*[GM]B)/i);
  return fallback ? fallback[1] : null;
}

function _pickDownloadFromHtml(html, base, ep) {
  var links = _links(html, base);
  for (var i = 0; i < links.length; i++) {
    var lk = links[i];
    if (lk.href.indexOf('/download/') !== -1 && _matchesEpisode(lk.text, ep)) return lk;
  }
  return null;
}

function getVideoSources(episodeUrl, opts) {
  var resName = (opts && opts.title) ? opts.title : episodeUrl;
  var ep = (opts && opts.episode) ? opts.episode : null;
  return _domain().then(function (base) {
    var resUrl = absUrl(episodeUrl, base);
    return _get(resUrl, base + '/').then(function (firstHtml) {
      if (!firstHtml) return [];
      function resolveChosen(html, chosen) {
        var meta = { filename: chosen.text, size: _extractSizeNear(html, chosen.index) };
        var fm = chosen.url.match(/\/download\/(?:page|view|file)\/(\d+)/i);
        if (fm) {
          return _extractFromFileId(chosen.url, fm[1], _qualityFromName(resName + ' ' + chosen.text), meta).then(function (src) {
            return src ? [src] : [];
          });
        }
        return _get(chosen.url, resUrl).then(function (dlHtml) {
          if (!dlHtml) return [];
          var subLinks = _links(dlHtml, base);
          for (var k = 0; k < subLinks.length; k++) {
            var sm = subLinks[k].url.match(/\/download\/(?:file|view)\/(\d+)/i);
            if (sm) {
              return _extractFromFileId(subLinks[k].url, sm[1], _qualityFromName(resName), meta).then(function (src) {
                return src ? [src] : [];
              });
            }
          }
          return [];
        });
      }
      var firstHit = _pickDownloadFromHtml(firstHtml, base, ep);
      if (firstHit) return resolveChosen(firstHtml, firstHit);
      if (!ep) return [];
      var maxP = Math.min(_maxPages(firstHtml), 10);
      if (maxP <= 1) return [];
      var pNum = 2;
      function nextEpPage() {
        if (pNum > maxP) return Promise.resolve([]);
        var pageUrl = resUrl.split('?')[0] + '?get-page=' + (pNum++);
        return _get(pageUrl, resUrl).then(function (pHtml) {
          if (!pHtml) return nextEpPage();
          var hit = _pickDownloadFromHtml(pHtml, base, ep);
          return hit ? resolveChosen(pHtml, hit) : nextEpPage();
        });
      }
      return nextEpPage();
    });
  });
}

function scrape(media) {
  if (!media || !media.title) return Promise.resolve([]);
  var mediaType = media.mediaType ? String(media.mediaType).toLowerCase() : 'movie';
  if (mediaType !== 'movie' && mediaType !== 'tv') return Promise.resolve([]);
  if (mediaType === 'movie' && !media.year) return Promise.resolve([]);

  var isTv = mediaType === 'tv';
  return _domain().then(function (base) {
    return _findTitlePage(base, media.title, media.year || null, mediaType).then(function (hit) {
      if (!hit) return [];
      var targetTokens = _baseTokens(media.title);
      return _crawlTitlePage(hit.url, base, targetTokens, isTv ? (media.season || null) : null, 0, hit.html).then(function (resolutions) {
        var list = resolutions.length ? resolutions : [{ title: 'HD', url: hit.url }];
        return Promise.all(list.map(function (r) {
          return getVideoSources(r.url, { title: r.title, episode: isTv ? (media.episode || null) : null });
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
