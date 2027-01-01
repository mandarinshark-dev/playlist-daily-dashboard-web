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
    var url = cfg.url.replace(/\/$/, '') + '/rest/v1/' + table + '?' +
      Object.keys(params).map(function (k) {
        return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]);
      }).join('&');
    return fetch(url, {
      headers: { apikey: cfg.anonKey, Authorization: 'Bearer ' + cfg.anonKey }
    }).then(function (resp) {
      if (!resp.ok) return resp.text().then(function (t) { throw new Error('Supabase 查询失败 ' + resp.status + ': ' + t.slice(0, 200)); });
      return resp.json();
    }).then(function (rows) {
      var batch = (rows || []).map(toZh);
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
