/* Supabase 只读适配层：把原有 WorkBuddy 数据表查询接口映射到 Supabase PostgREST */
(function () {
  'use strict';
  var cfg = window.__CLOUD_CONFIG__ || {};
  var TABLES = {
    'OHN9xHwqH79bVXSysyXQ2s': 'playlist_daily',
    'k0RBqhVUMsQTy8vgcnty34': 'talent_daily',
    'dSEzCXXslTieyuHzwVouB3': 'playlist_daily_detail'
  };
  var COLS = {
    playlist_daily: 'stat_date,account,playlist_name,daily_play,cumulative_play,genre,remark,platform',
    talent_daily: 'stat_date,account,playlist_name,daily_play,cumulative_play,genre,remark,platform,source',
    playlist_daily_detail: 'stat_date,platform,account,playlist_name,playlist_key,daily_play,cumulative_play,genre,source'
  };
  var FIELDS = {
    '日期': 'stat_date', '账号': 'account', '歌单名称': 'playlist_name',
    '当日播放量': 'daily_play', '累计播放量': 'cumulative_play',
    '歌单类型': 'genre', '备注': 'remark', '平台': 'platform',
    '歌单ID': 'playlist_key', '数据来源': 'source'
  };
  var REVERSE = {};
  Object.keys(FIELDS).forEach(function (zh) { REVERSE[FIELDS[zh]] = zh; });

  function toZh(r) {
    var o = {};
    Object.keys(REVERSE).forEach(function (en) {
      if (r[en] !== undefined) o[REVERSE[en]] = r[en];
    });
    return o;
  }

  function encodeFilter(filter, params) {
    if (!filter) return;
    if (filter.and && filter.and.length) {
      filter.and.forEach(function (f) { encodeFilter(f, params); });
      return;
    }
    var prop = filter.property;
    if (!prop || !prop.property) return;
    var col = FIELDS[prop.property];
    if (!col) return;
    var txt = prop.text || {};
    if (txt.equals !== undefined) params[col] = 'eq.' + txt.equals;
    else if (txt.contains) params[col] = 'ilike.%' + txt.contains + '%';
  }

  function query(opt) {
    var table = TABLES[opt.databaseId];
    if (!table) return Promise.reject(new Error('未知数据表: ' + opt.databaseId));
    if (!cfg.url || !cfg.anonKey) return Promise.reject(new Error('云端配置未就绪：请填写 cloud-config.js'));
    var pageSize = Number(opt.pageSize) || 200;
    var offset = Number(opt.startCursor) || 0;
    var params = { select: COLS[table], limit: String(pageSize), offset: String(offset) };
    encodeFilter(opt.filter, params);
    // 自有歌单主表只展示日播 >100，服务端过滤减少分页请求与传输量（达人表阈值仍为 >10）
    if (table === 'playlist_daily') params.daily_play = 'gt.100';
    var sort = (opt.sorts || [])[0];
    if (sort && sort.property) {
      var scol = FIELDS[sort.property];
      if (scol) params.order = scol + '.' + (sort.direction === 'descending' ? 'desc' : 'asc');
    } else if (table === 'playlist_daily_detail') {
      params.order = 'stat_date.asc';
    } else {
      params.order = 'stat_date.asc';
    }
    var base = cfg.url.replace(/\/$/, '') + '/rest/v1/' + table;
    var baseHeaders = { apikey: cfg.anonKey, Authorization: 'Bearer ' + cfg.anonKey };
    function urlAt(off) {
      var p = {};
      Object.keys(params).forEach(function (k) { p[k] = params[k]; });
      p.offset = String(off);
      return base + '?' + Object.keys(p).map(function (k) {
        return encodeURIComponent(k) + '=' + encodeURIComponent(p[k]);
      }).join('&');
    }
    function req(off, extraHeaders) {
      var headers = {};
      Object.keys(baseHeaders).forEach(function (k) { headers[k] = baseHeaders[k]; });
      if (extraHeaders) Object.keys(extraHeaders).forEach(function (k) { headers[k] = extraHeaders[k]; });
      return fetch(urlAt(off), { headers: headers }).then(function (resp) {
        if (!resp.ok) return resp.text().then(function (t) { throw new Error('Supabase 查询失败 ' + resp.status + ': ' + t.slice(0, 200)); });
        var range = resp.headers.get('content-range');
        return resp.json().then(function (rows) { return { rows: rows || [], range: range }; });
      });
    }
    // 一次拿全量：先取首页并读 count，再并发拉剩余页，避免移动端串行等待过久
    if (opt.fetchAll) {
      return req(0, { Prefer: 'count=exact' }).then(function (first) {
        var m = /\/(\d+)$/.exec(first.range || '');
        var total = m ? Number(m[1]) : first.rows.length;
        var reqs = [];
        for (var off = pageSize; off < total; off += pageSize) reqs.push(req(off));
        return Promise.all(reqs).then(function (rest) {
          var all = first.rows.slice();
          rest.forEach(function (x) { all = all.concat(x.rows); });
          var batch = all.map(toZh);
          return { results: batch, hasMore: false, nextCursor: String(batch.length) };
        });
      });
    }
    return req(offset).then(function (res) {
      var batch = res.rows.map(toZh);
      return {
        results: batch,
        hasMore: batch.length >= pageSize,
        nextCursor: String(offset + batch.length)
      };
    });
  }

  window.__SMART_PAGE__ = {
    database: {
      query: query,
      getSchema: function () { return Promise.resolve({}); },
      addRecord: function () {
        return Promise.reject(new Error('云端版为只读展示；数据由每日定时采集自动写入'));
      }
    }
  };
})();
