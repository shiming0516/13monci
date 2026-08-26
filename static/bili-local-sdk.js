(function () {
  'use strict';
  var bootstrap = window.__BILI_LOCAL_BOOTSTRAP__ || {};
  var baseUrl = bootstrap.baseUrl || window.location.origin;
  var token = bootstrap.token || '';
  var listeners = [];
  var eventSource = null;
  var heartbeatTimer = null;
  var connected = false;

  function api(path, options) {
    options = options || {};
    var headers = Object.assign({ Accept: 'application/json' }, options.headers || {});
    if (token) headers.Authorization = 'Bearer ' + token;
    return fetch(baseUrl + path, Object.assign({ credentials: 'include', headers: headers }, options)).then(function (response) {
      return response.json().then(function (payload) {
        if (!response.ok) throw new Error(payload && payload.error ? payload.error.message : '本地服务请求失败');
        return payload;
      });
    });
  }

  function connect() {
    return api('/api/v1/session').then(function (payload) {
      token = payload.data.token || token;
      connected = true;
      if (!heartbeatTimer) heartbeatTimer = window.setInterval(function () { api('/api/v1/heartbeat', { method: 'POST' }).catch(function () {}); }, 15000);
      if (!eventSource) {
        eventSource = new EventSource(baseUrl + '/api/v1/live/events/stream');
        eventSource.onmessage = function (event) { try { listeners.slice().forEach(function (listener) { listener(JSON.parse(event.data)); }); } catch (_) {} };
        eventSource.onerror = function () { eventSource && eventSource.close(); eventSource = null; };
      }
      return payload.data;
    });
  }

  function get(path) { return (connected ? Promise.resolve() : connect()).then(function () { return api(path); }).then(function (payload) { return payload.data; }); }
  function subscribeLiveEvents(listener) { listeners.push(listener); return function () { listeners = listeners.filter(function (item) { return item !== listener; }); }; }
  function exitWorkbench() { return api('/api/v1/workbench/exit', { method: 'POST' }).finally(function () { if (eventSource) eventSource.close(); if (heartbeatTimer) window.clearInterval(heartbeatTimer); }); }
  function syncNow() { return api('/api/v1/sync', { method: 'POST' }).then(function (payload) { return payload.data; }); }

  window.BiliLocal = {
    connect: connect,
    getAccount: function () { return get('/api/v1/account'); },
    getVideos: function (query) { return get('/api/v1/videos' + (query ? '?' + new URLSearchParams(query).toString() : '')); },
    getDynamics: function (query) { return get('/api/v1/dynamics' + (query ? '?' + new URLSearchParams(query).toString() : '')); },
    getLiveStatus: function () { return get('/api/v1/live'); },
    getLiveSessions: function () { return get('/api/v1/live/sessions'); },
    getLiveEvents: function (query) { return get('/api/v1/live/events' + (query ? '?' + new URLSearchParams(query).toString() : '')); },
    subscribeLiveEvents: subscribeLiveEvents,
    syncNow: syncNow,
    exitWorkbench: exitWorkbench,
    get baseUrl() { return baseUrl; },
  };

  function el(tag, className, text) { var node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node; }
  function mountPanel() {
    if (document.getElementById('bili-local-panel')) return;
    var style = el('style'); style.textContent = '#bili-local-toggle{position:fixed;right:18px;bottom:18px;z-index:2147483646;width:44px;height:44px;border:0;border-radius:12px;background:#111827;color:#fff;box-shadow:0 8px 24px #0f172a33;cursor:pointer;font:700 16px system-ui}#bili-local-panel{position:fixed;right:18px;bottom:72px;z-index:2147483645;width:354px;max-height:min(690px,calc(100vh - 100px));overflow:auto;background:#fff;color:#18202d;border:1px solid #e3e8ee;border-radius:16px;box-shadow:0 18px 50px #0f172a2b;font:13px system-ui,-apple-system,"Microsoft YaHei",sans-serif;display:none}#bili-local-panel.open{display:block}#bili-local-panel *{box-sizing:border-box}#bili-local-panel .bl-head{padding:17px 18px 14px;border-bottom:1px solid #edf0f4;display:flex;align-items:center;justify-content:space-between}#bili-local-panel .bl-title{font-size:15px;font-weight:800;letter-spacing:-.02em}#bili-local-panel .bl-caption{font-size:10px;color:#8a97a6;margin-top:4px}#bili-local-panel .bl-tabs{display:flex;gap:5px;padding:12px 14px 0}#bili-local-panel .bl-tab{border:0;background:#f4f6f8;border-radius:7px;padding:7px 10px;color:#788697;font-size:11px;cursor:pointer}#bili-local-panel .bl-tab.active{background:#fff0f3;color:#df3f63;font-weight:800}#bili-local-panel .bl-body{padding:12px 14px 15px}.bl-account{display:flex;align-items:center;gap:11px;padding:12px;background:#f7f9fb;border-radius:10px}.bl-avatar{width:35px;height:35px;border-radius:50%;background:#e7ebef;object-fit:cover}.bl-account strong{display:block;font-size:13px}.bl-account small{display:block;color:#8b98a8;margin-top:3px;font-size:10px}.bl-metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin:10px 0}.bl-metric{background:#f7f9fb;border-radius:9px;padding:9px 8px}.bl-metric b{display:block;font-size:16px;letter-spacing:-.03em}.bl-metric span{color:#8b98a8;font-size:10px;margin-top:3px;display:block}.bl-live{border:1px solid #e4eaef;border-radius:10px;overflow:hidden}.bl-live-cover{height:88px;background:#e9eef2 center/cover no-repeat}.bl-live-copy{padding:10px}.bl-live-copy strong{display:block;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bl-live-copy small{display:block;color:#8794a3;margin-top:4px;font-size:10px}.bl-badge{display:inline-flex;align-items:center;gap:5px;font-size:10px;font-weight:800;color:#0a8b6b;margin-bottom:5px}.bl-badge.off{color:#8995a4}.bl-list{display:flex;flex-direction:column;gap:7px}.bl-item{padding:9px 10px;background:#f7f9fb;border-radius:8px}.bl-item strong{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11px}.bl-item small{display:block;color:#8a97a6;font-size:10px;margin-top:4px}.bl-event{display:flex;gap:7px;padding:8px 0;border-bottom:1px solid #edf0f4;font-size:11px}.bl-event:last-child{border-bottom:0}.bl-event-dot{width:6px;height:6px;border-radius:50%;background:#ef476f;margin-top:4px;flex:none}.bl-empty{color:#8b98a8;font-size:11px;padding:17px 5px;text-align:center}.bl-actions{display:flex;justify-content:flex-end;gap:7px;margin-top:12px}.bl-actions button{border:1px solid #e0e6ed;background:#fff;border-radius:7px;color:#667587;padding:7px 9px;font-size:10px;cursor:pointer}.bl-actions .bl-primary{background:#ef476f;border-color:#ef476f;color:#fff}'; document.head.appendChild(style);
    var toggle = el('button', '', 'B'); toggle.id = 'bili-local-toggle'; toggle.title = '打开 B 站数据'; document.body.appendChild(toggle);
    var panel = el('aside'); panel.id = 'bili-local-panel'; panel.innerHTML = '<div class="bl-head"><div><div class="bl-title">B 站数据</div><div class="bl-caption">本机连接 · 数据不出电脑</div></div><span class="status-dot"></span></div><div class="bl-tabs"><button class="bl-tab active" data-tab="overview">概览</button><button class="bl-tab" data-tab="videos">视频</button><button class="bl-tab" data-tab="dynamics">动态</button><button class="bl-tab" data-tab="live">直播</button></div><div class="bl-body"></div>'; document.body.appendChild(panel);
    var body = panel.querySelector('.bl-body'); var activeTab = 'overview'; var cache = {};
    function render() { body.innerHTML = '<div class="bl-empty">正在读取本地数据…</div>'; get('/api/v1/' + (activeTab === 'overview' ? 'account' : activeTab === 'videos' ? 'videos?limit=6' : activeTab === 'dynamics' ? 'dynamics?limit=6' : 'live')).then(function (data) { cache[activeTab] = data; if (activeTab === 'overview') renderOverview(data); else if (activeTab === 'videos') renderVideos(data); else if (activeTab === 'dynamics') renderDynamics(data); else renderLive(data); }).catch(function (error) { body.innerHTML = '<div class="bl-empty">' + (error.message || '服务尚未连接') + '</div>'; }); }
    function renderOverview(data) { body.innerHTML = '<div class="bl-account"><div class="bl-avatar"></div><div><strong>' + escapeHtml(data.name || '尚未绑定账号') + '</strong><small>UID ' + (data.mid || '—') + '</small></div></div><div class="bl-metrics"><div class="bl-metric"><b>' + fmt(data.follower) + '</b><span>粉丝</span></div><div class="bl-metric"><b>' + fmt(data.following) + '</b><span>关注</span></div><div class="bl-metric"><b>' + fmt(data.videoCount) + '</b><span>投稿</span></div></div><div class="bl-actions"><button class="bl-primary" data-action="sync">立即同步</button><button data-action="exit">退出工作台</button></div>'; }
    function renderVideos(payload) { var items = payload.data || []; body.innerHTML = '<div class="bl-list">' + (items.length ? items.map(function (item) { return '<a class="bl-item" href="' + escapeAttr(item.url) + '" target="_blank" rel="noreferrer"><strong>' + escapeHtml(item.title) + '</strong><small>' + fmt(item.views) + ' 播放 · ' + new Date(item.publishedAt).toLocaleDateString() + '</small></a>'; }).join('') : '<div class="bl-empty">当前账号还没有公开投稿</div>') + '</div>'; }
    function renderDynamics(payload) { var items = payload.data || []; body.innerHTML = '<div class="bl-list">' + (items.length ? items.map(function (item) { return '<a class="bl-item" href="' + escapeAttr(item.url) + '" target="_blank" rel="noreferrer"><strong>' + escapeHtml(item.text || '图片或转发动态') + '</strong><small>' + new Date(item.publishedAt).toLocaleString() + '</small></a>'; }).join('') : '<div class="bl-empty">当前账号还没有可读取的公开动态<br>发布后点“概览 → 立即同步”即可查看</div>') + '</div>'; }
    function renderLive(data) { body.innerHTML = '<div class="bl-live"><div class="bl-live-cover" style="background-image:url(' + escapeAttr(data.cover || '') + ')"></div><div class="bl-live-copy"><span class="bl-badge ' + (data.live ? '' : 'off') + '"><span class="status-dot"></span>' + (data.live ? '正在直播' : '当前未开播') + '</span><strong>' + escapeHtml(data.title || '尚未绑定直播间') + '</strong><small>' + (data.roomId ? '房间 ' + data.roomId + ' · ' + fmt(data.online) + ' 人气' : '绑定账号后自动检测直播状态') + '</small></div></div><div id="bl-events" class="bl-list" style="margin-top:10px"><div class="bl-empty">直播时会显示实时事件</div></div>'; get('/api/v1/live/events?limit=8').then(function (payload) { var events = payload || []; var node = document.getElementById('bl-events'); if (node && events.length) node.innerHTML = events.map(function (event) { return '<div class="bl-event"><span class="bl-event-dot"></span><span><b>' + escapeHtml(event.userName || '系统') + '</b> ' + escapeHtml(event.content || '') + '</span></div>'; }).join(''); }); }
    function fmt(value) { return Number(value || 0).toLocaleString('zh-CN'); }
    function escapeHtml(value) { return String(value || '').replace(/[&<>"']/g, function (char) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]; }); }
    function escapeAttr(value) { return escapeHtml(value).replace(/javascript:/gi, ''); }
    toggle.addEventListener('click', function () { panel.classList.toggle('open'); if (panel.classList.contains('open')) render(); });
    panel.querySelectorAll('.bl-tab').forEach(function (button) { button.addEventListener('click', function () { panel.querySelectorAll('.bl-tab').forEach(function (item) { item.classList.remove('active'); }); button.classList.add('active'); activeTab = button.dataset.tab; render(); }); });
    panel.addEventListener('click', function (event) { var action = event.target.closest('[data-action]'); if (!action) return; if (action.dataset.action === 'sync') { syncNow().then(render); } if (action.dataset.action === 'exit') exitWorkbench().then(function () { panel.innerHTML = '<div class="bl-empty">工作台连接已结束</div>'; }); });
    connect().catch(function () {});
    subscribeLiveEvents(function () { if (panel.classList.contains('open') && activeTab === 'live') render(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountPanel); else mountPanel();
}());
