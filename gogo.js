// AniGoGo — anime source for EzMV (animex.one API)

var SOURCE_ID = (typeof __SOURCE_ID !== 'undefined' && __SOURCE_ID)
  ? String(__SOURCE_ID) : 'gogo';

var DOMAINS_URL = 'https://backend-revised.mkdummy2025.workers.dev/api/v1/config/domains/sources';
var SITE = 'https://animex.one';
var GQL_URL = 'https://graphql.animex.one/graphql';
var PP_URL = 'https://pp.animex.one/rest/api/';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
var _domPromise = null;

function _ensureDomain() {
  if (_domPromise) return _domPromise;
  _domPromise = fetch(DOMAINS_URL, { headers: { 'User-Agent': UA } }).then(function (r) {
    if (!r || r.status >= 400) return SITE;
    var j = {}; try { j = JSON.parse(r.body || '{}'); } catch (e) {}
    if (j && j.gogo) {
      SITE = String(j.gogo).replace(/\/+$/, '');
      var host = SITE.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
      GQL_URL = 'https://graphql.' + host + '/graphql';
      PP_URL = 'https://pp.' + host + '/rest/api/';
    }
    return SITE;
  }).catch(function () { return SITE; });
  return _domPromise;
}

async function _req(url, options) {
  options = options || {};
  var headers = Object.assign({
    'User-Agent': UA,
    'Origin': SITE,
    'Referer': SITE + '/'
  }, options.headers || {});

  var fetchOpts = {
    method: options.method || 'GET',
    headers: headers
  };

  if (options.data != null) {
    fetchOpts.body = typeof options.data === 'string' ? options.data : JSON.stringify(options.data);
  } else if (options.body != null) {
    fetchOpts.body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
  }

  var res = await fetch(url, fetchOpts);
  var body = (res && res.body) != null ? res.body : '';
  if (typeof body === 'string') {
    try {
      return JSON.parse(body);
    } catch (e) {
      return body;
    }
  }
  return body;
}

function getInfo() {
  return {
    id: SOURCE_ID,
    name: 'AniGoGo',
    lang: 'en',
    baseUrl: SITE,
    logo: 'https://anilist.co/img/icons/apple-touch-icon.png',
    type: 'anime',
    version: '1.0.0'
  };
}

async function search(kw, page) {
  await _ensureDomain();
  console.log('[AniGoGo][search] Searching keyword="' + kw + '"');
  var query = `
    query FastSearch($query: String, $limit: Int) {
      catalogAnime(filter: { query: $query }, limit: $limit) {
        items {
          id
          titleEnglish
          titleRomaji
        }
      }
    }
  `;
  var res = await _req(GQL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    data: {
      query: query,
      variables: {
        query: kw,
        limit: 15
      }
    }
  });

  var items = (res && res.data && res.data.catalogAnime && res.data.catalogAnime.items) || [];
  console.log('[AniGoGo][search] Found ' + items.length + ' item(s)');
  return items.map(function (item) {
    var title = item.titleEnglish || item.titleRomaji || item.id || 'N/A';
    return {
      id: item.id.toString(),
      title: title,
      url: item.id.toString()
    };
  });
}

async function getDetail(url) {
  var animeId = String(url);
  console.log('[AniGoGo][getDetail] Loading details for animeId="' + animeId + '"');
  await _ensureDomain();
  var episodes = [];
  try {
    var epRes = await _req(PP_URL + 'episodes?id=' + encodeURIComponent(animeId));
    if (Array.isArray(epRes) && epRes.length > 0) {
      episodes = epRes.map(function (ep) {
        var epNum = ep.number;
        var epTitle = (ep.titles && (ep.titles.en || ep.titles.x_jat || ep.titles.ja)) || ('Episode ' + epNum);
        return {
          id: animeId + ';' + epNum,
          number: epNum,
          title: 'Ep ' + epNum + ': ' + epTitle,
          url: animeId + ';' + epNum
        };
      });
    }
  } catch (e) {
    console.warn('[AniGoGo][getDetail] Episode fetch error: ' + (e && e.message || e));
  }
  console.log('[AniGoGo][getDetail] Found ' + episodes.length + ' episode(s)');

  if (episodes.length === 0) {
    episodes = [
      {
        id: animeId + ';1',
        number: 1,
        title: 'Episode 1',
        url: animeId + ';1'
      }
    ];
  }

  return {
    id: animeId,
    episodes: episodes
  };
}

async function getVideoSources(episodeUrl) {
  var parts = String(episodeUrl).split(';');
  var animeId = parts[0];
  var epNum = parts[1] || '1';
  console.log('[AniGoGo][getVideoSources] Fetching sources for animeId="' + animeId + '" ep=' + epNum);

  await _ensureDomain();
  var providerId = 'nero';
  try {
    var serverRes = await _req(PP_URL + 'servers?id=' + encodeURIComponent(animeId) + '&epNum=' + encodeURIComponent(epNum));
    if (serverRes && serverRes.subProviders && serverRes.subProviders.length > 0) {
      var defaultProv = serverRes.subProviders.find(function (p) { return p.default; });
      providerId = defaultProv ? defaultProv.id : serverRes.subProviders[0].id;
    }
  } catch (e) {
    console.warn('[AniGoGo][getVideoSources] Servers fetch error: ' + (e && e.message || e));
  }
  console.log('[AniGoGo][getVideoSources] Selected providerId="' + providerId + '"');

  var sourcesRes = await _req(PP_URL + 'sources?id=' + encodeURIComponent(animeId) +
    '&epNum=' + encodeURIComponent(epNum) + '&type=sub&providerId=' + encodeURIComponent(providerId));

  var sources = (sourcesRes && sourcesRes.sources) || [];
  var streamUrl = '';
  if (sources.length > 0) {
    streamUrl = sources[0].url || '';
  }

  var subtitles = ((sourcesRes && sourcesRes.tracks) || [])
    .filter(function (t) {
      return t && t.url && (!t.kind || t.kind === 'captions' || t.kind === 'subtitles');
    })
    .map(function (t) {
      var label = t.label || t.lang || 'Subtitle';
      var format = /\.srt(\?|$)/i.test(t.url) ? 'srt' : /\.ass(\?|$)/i.test(t.url) ? 'ass' : 'vtt';
      return {
        url: t.url,
        lang: t.lang || label,
        label: label,
        format: format,
        'default': !!t['default']
      };
    });

  var reqHeaders = (sourcesRes && sourcesRes.headers) || {
    Referer: SITE + '/'
  };

  if (!streamUrl) {
    console.warn('[AniGoGo][getVideoSources] No streamUrl resolved from provider ' + providerId);
    return [];
  }
  console.log('[AniGoGo][getVideoSources] Resolved stream URL: ' + streamUrl);

  return [{
    url: streamUrl,
    quality: 'Auto',
    headers: reqHeaders,
    subtitles: subtitles
  }];
}

async function scrape(media) {
  try {
    var rawTitle = (media && media.title) || '';
    var title = rawTitle
      .replace(/\s+s\d+e\d+.*$/i, '')
      .replace(/\s+season\s*\d+.*$/i, '')
      .trim() || rawTitle;
    var episode = (media && media.episode) || 1;
    console.log('[AniGoGo][scrape] Starting scrape for title="' + title + '" ep=' + episode);
    if (!title) {
      console.warn('[AniGoGo][scrape] Title is empty');
      return [];
    }

    var searchResults = await search(title, 1);
    if (!searchResults || !searchResults.length) {
      console.warn('[AniGoGo][scrape] 0 search results for "' + title + '"');
      return [];
    }

    var card = searchResults[0];
    var animeId = card.url || card.id;
    console.log('[AniGoGo][scrape] Top matched animeId="' + animeId + '" (' + (card.title || '') + ')');
    var itemDetail = await getDetail(animeId);
    var episodes = (itemDetail && itemDetail.episodes) || [];
    if (!episodes.length) {
      console.warn('[AniGoGo][scrape] 0 episodes found in details for ' + animeId);
      return [];
    }

    var epTarget = null;
    for (var i = 0; i < episodes.length; i++) {
      var ep = episodes[i];
      if (ep.number == episode || (ep.id && String(ep.id).endsWith(';' + episode))) {
        epTarget = ep;
        break;
      }
    }
    if (!epTarget) {
      console.log('[AniGoGo][scrape] Episode ' + episode + ' not matched exactly; defaulting to first episode');
      epTarget = episodes[0];
    }
    console.log('[AniGoGo][scrape] Target episode: number=' + epTarget.number + ' id=' + epTarget.id);

    var epUrl = epTarget.url || epTarget.id;
    var sources = await getVideoSources(epUrl);
    console.log('[AniGoGo][scrape] Extracted ' + (sources ? sources.length : 0) + ' stream(s)');
    return sources || [];
  } catch (e) {
    console.error('[AniGoGo][scrape] Error during scrape: ' + (e && e.stack || e));
    return [];
  }
}
