/* 官方魔典 → 城镇广场 的状态桥
   官方魔典是个前端 Vue 应用，状态全在 Vuex 里。这里读它的 store，
   把「座位 / 名字 / 角色 / 生死 / 鬼票」整份快照推给本地服务，
   平板端的城镇广场就能跟着变。 */
(function () {
  'use strict';

  var q = new URLSearchParams(location.search);
  var code = String(q.get('room') || '').toUpperCase();
  var hasRoom = /^[A-Z0-9]{4}$/.test(code);

  var store = null;
  var last = '';
  var inflight = false;
  var retryAt = 0;

  function getStore() {
    var app = document.getElementById('app');
    if (!app || !app.__vue__ || !app.__vue__.$store) return null;
    return app.__vue__.$store;
  }

  function snapshot() {
    var s = (store && store.state && store.state.players) || {};
    var arr = Array.isArray(s.players) ? s.players : [];
    return arr.map(function (p, i) {
      p = p || {};
      return {
        seat: i + 1,
        name: String(p.name || '').trim() || ('座位' + (i + 1)),
        character: p.role && p.role.id ? String(p.role.id) : null,
        status: p.isDead ? (p.isVoteless ? 'deadNone' : 'deadVote') : 'alive'
      };
    });
  }

  var applying = false;

  var hadSeats = false;   // 这次会话里有没有过座位（用于判断「删光了」）

  function push(force) {
    if (applying) return;
    if (!store) {
      store = getStore();
      if (!store) return;
    }
    if (inflight || Date.now() < retryAt) return;
    var snap;
    try {
      snap = snapshot();
    } catch (err) {
      return;
    }
    var sig = JSON.stringify(snap);
    if (!force && sig === last) return;
    last = sig;

    /* 用户主动把座位删光了：允许把空列表推上去；
       但刚打开页面时的空列表不能推（否则会把桌上已有的牌冲掉） */
    var body = { players: snap, scriptName: scriptName() };
    if (snap.length) {
      hadSeats = true;
    } else if (hadSeats) {
      body.allowEmpty = true;
      hadSeats = false;
    }

    inflight = true;
    fetch('/api/room/' + code + '/phone', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (res) {
      inflight = false;
      if (!res.ok) throw new Error('HTTP ' + res.status);
    }).catch(function () {
      inflight = false;
      last = '';
      retryAt = Date.now() + 2500;
    });
  }

  /* 没带房间码时：如果只有一个房间，自动接上（否则提示/身份这些同步功能用不了） */
  function adoptRoomIfNeeded() {
    if (hasRoom) return;
    fetch('/api/rooms', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var rooms = (d && d.rooms) || [];
        if (rooms.length !== 1 || !rooms[0].code) return;
        var u = new URL(location.href);
        u.searchParams.set('room', rooms[0].code);
        location.replace(u.toString());
      })
      .catch(function () { /* 离线就跳过 */ });
  }

  function start() {
    store = getStore();
    if (!store) {
      setTimeout(start, 300);
      return;
    }
    try {
      store.subscribe(function () { push(false); });
    } catch (err) {
      /* 没有 subscribe 就靠轮询 */
    }
    push(true);
    setInterval(function () { push(false); }, 900);
  }

  /* 所有浮动按钮放进同一层，横屏时跟着整页一起旋 */
  function toolsLayer() {
    var el = document.getElementById('gs-tools');
    if (!el) {
      el = document.createElement('div');
      el.id = 'gs-tools';
      el.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:2147483000';
      document.body.appendChild(el);
    }
    return el;
  }

  function rotateToolsLayer() {
    var el = toolsLayer();
    if (rotated) {
      var vw = window.innerWidth;
      var vh = window.innerHeight;
      el.style.width = vh + 'px';
      el.style.height = vw + 'px';
      el.style.transformOrigin = '0 0';
      el.style.transform = 'translateX(' + vw + 'px) rotate(90deg)';
    } else {
      el.style.width = '';
      el.style.height = '';
      el.style.transformOrigin = '';
      el.style.transform = '';
    }
  }

  /* 官方网页版加座位只有键盘 [A]，手机上没有键盘。
     触屏设备补一个小按钮，点它等价于按一下 A。 */
  /* 信息提示：说书人常用的一句话提示工具，点开就是大字号，直接递给玩家看 */
  /* 下发身份：传递手机领牌 */
  function scriptName() {
    try {
      var st = (store || getStore());
      var ed = st && st.state && st.state.edition;
      return (ed && ed.name) || '';
    } catch (e) {
      return '';
    }
  }

  /* 当前剧本：内置剧本用 edition，自定义/缝合剧本用角色 id 列表 */
  function scriptQuery() {
    try {
      var st = (store || getStore());
      if (!st || !st.state) return '';
      var ed = st.state.edition || {};
      var custom = [];
      try {
        custom = (st.state.customRoles || []).map(function (r) { return r && r.id; }).filter(Boolean);
      } catch (e) {
        custom = [];
      }
      /* 以魔典当前的角色池为准（内置剧本、自制剧本都适用） */
      var ids = [];
      try {
        var pool = st.state.roles;
        if (pool && typeof pool.forEach === 'function') {
          pool.forEach(function (r, k) { ids.push(r && r.id ? r.id : k); });
        }
      } catch (e) {
        ids = [];
      }
      if (!ids.length && custom.length) ids = custom;

      var q = [];
      if (ids.length) q.push('roles=' + encodeURIComponent(ids.join(',')));
      else if (ed.id && ed.id !== 'custom') q.push('edition=' + encodeURIComponent(ed.id));
      if (ed.name) q.push('name=' + encodeURIComponent(ed.name));
      return q.length ? ('?' + q.join('&')) : '';
    } catch (e) {
      return '';
    }
  }

  /* 工具页用页内浮层打开，关掉就回到魔典原状（不会离开这一页） */
  var hintLayer = null;
  /* 横屏时把工具浮层也转过去，并按横屏排版打开 */
  function rotateOverlay() {
    var frame = document.getElementById('gs-hint-frame');
    if (!frame) return;
    var layer = document.getElementById('gs-hint-layer');
    if (layer) {
      layer.style.width = '100%';
      layer.style.height = '100%';
    }
    if (rotated) {
      var vw = window.innerWidth;
      var vh = window.innerHeight;
      frame.style.width = vh + 'px';
      frame.style.height = vw + 'px';
      frame.style.transformOrigin = '0 0';
      frame.style.transform = 'translateX(' + vw + 'px) rotate(90deg)';
    } else {
      frame.style.width = '100%';
      frame.style.height = '100%';
      frame.style.transformOrigin = '';
      frame.style.transform = '';
    }
  }

  function landscapeUrl(u) {
    if (!rotated || !u) return u;
    return u + (u.indexOf('?') >= 0 ? '&' : '?') + 'landscape=1';
  }

  function ensureOverlay(target) {
    if (!hintLayer) {
      hintLayer = document.createElement('div');
      hintLayer.id = 'gs-hint-layer';
      hintLayer.style.cssText = [
        'position:absolute', 'inset:0', 'z-index:2147483600',
        'background:#08070b', 'display:none',
        '-webkit-tap-highlight-color:transparent'
      ].join(';');

      hintLayer.style.background = 'transparent';

      var loading = document.createElement('div');
      loading.id = 'gs-hint-loading';
      loading.textContent = '载入中…';
      loading.style.cssText = [
        'position:absolute', 'left:50%', 'top:50%', 'transform:translate(-50%,-50%)',
        'z-index:2', 'color:#d9b978', 'font:600 15px/1 -apple-system,sans-serif',
        'letter-spacing:.12em', 'opacity:.9', 'pointer-events:none',
        'text-shadow:0 2px 10px #000'
      ].join(';');
      hintLayer.appendChild(loading);

      var frame = document.createElement('iframe');
      frame.id = 'gs-hint-frame';
      frame.setAttribute('title', '工具');
      frame.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;background:transparent;opacity:0;transition:opacity .15s ease';
      frame.src = target || '/xrh';
      frame.addEventListener('load', function () {
        frame.style.opacity = '1';
        var l = document.getElementById('gs-hint-loading');
        if (l) l.style.display = 'none';
      });

      hintLayer.appendChild(frame);
      document.body.appendChild(hintLayer);

      /* 工具里按 Esc 或自己退出时也能关掉浮层 */
      window.addEventListener('message', function (ev) {
        if (ev && ev.data === 'deal-applied') { overlayOpen = false; pullRoles(); }
        if (ev && (ev.data === 'xrh-close' || ev.data === 'deal-close')) {
          hintLayer.style.display = 'none';
          overlayOpen = false;
          pullRoles();
        }
      });
    }
    return hintLayer;
  }

  function openOverlay(target) {
    ensureOverlay(target);
    var fr = document.getElementById('gs-hint-frame');
    if (fr && target) {
      var want = new URL(landscapeUrl(target), location.href).href;
      if (fr.src !== want) fr.src = want;      // 地址没变就别重载（否则每次都黑一下）
    }
    hintLayer.style.display = 'block';
    rotateOverlay();
    pushScriptToTool();
    overlayOpen = true;          // 浮层里在操作（比如下发），暂停回写避免魔典反复重绘
    if (hasRoom) push(true);
  }

  /* 空闲时就把提示页加载好：先用已知的房间码起一个，剧本信息随后用消息补进去 */
  function preloadHint() {
    if (!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches)) return;
    var parts = [];
    if (hasRoom) parts.push('room=' + encodeURIComponent(code));
    fetch('/ct-role-data.json', { cache: 'force-cache' }).catch(function () { /* noop */ });
    ensureOverlay('/xrh' + (parts.length ? '?' + parts.join('&') : ''));
    pushScriptToTool();
  }

  /* 等魔典的 store 就绪后，把「当前剧本的角色池」发给工具页（不重载） */
  function pushScriptToTool() {
    var st = (store || getStore());
    if (!st || !st.state) { setTimeout(pushScriptToTool, 300); return; }
    var fr = document.getElementById('gs-hint-frame');
    if (!fr || !fr.contentWindow) { setTimeout(pushScriptToTool, 300); return; }
    var q = scriptQuery().replace(/^\?/, '');
    var params = new URLSearchParams(q);
    var roles = (params.get('roles') || '').split(',').filter(Boolean);
    if (!roles.length) return;
    try {
      fr.contentWindow.postMessage({
        type: 'ct-script',
        roles: roles,
        name: params.get('name') || '',
        edition: params.get('edition') || ''
      }, '*');
    } catch (e) { /* noop */ }
  }

  /* ---------- 平板显示身份（说书人控制） ---------- */
  var revealOn = false;

  function refreshRevealLabel() {
    var b = document.getElementById('gs-reveal');
    if (!b) return;
    b.textContent = revealOn ? '盖住身份' : '显示身份';
    b.style.borderColor = revealOn ? 'rgba(220,120,110,.75)' : 'rgba(217,185,120,.42)';
    b.style.color = revealOn ? '#ffd9d2' : '#e8dcc2';
  }

  function sendReveal(on) {
    revealOn = on;
    refreshRevealLabel();
    if (!hasRoom) return;
    fetch('/api/room/' + code + '/intent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'reveal', on: on })
    }).catch(function () { /* 离线跳过 */ });
  }

  function confirmReveal() {
    var mask = document.createElement('div');
    mask.id = 'gs-reveal-mask';
    mask.style.cssText = 'position:fixed;inset:0;z-index:2147483600;display:grid;place-items:center;background:rgba(4,3,6,.78);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)';
    mask.innerHTML =
      '<div style="width:min(360px,84vw);padding:22px;border-radius:18px;background:linear-gradient(180deg,#1b1622,#120f17);border:1px solid rgba(217,185,120,.4);text-align:center">' +
      '<h3 style="margin:0 0 10px;font-size:17px;color:#f3e3bd">在平板显示所有身份？</h3>' +
      '<p style="margin:0 0 18px;font-size:13px;line-height:1.7;color:#a99b89">城镇广场每个名牌下会露出角色图标与名字，桌上的人都看得见。</p>' +
      '<div style="display:flex;gap:10px;justify-content:center">' +
      '<button type="button" id="gs-reveal-cancel" style="flex:1;padding:11px;border-radius:11px;border:1px solid rgba(255,255,255,.14);background:rgba(30,24,36,.9);color:#b9ab99;font:600 14px/1 inherit">取消</button>' +
      '<button type="button" id="gs-reveal-ok" style="flex:1;padding:11px;border-radius:11px;border:1px solid rgba(220,120,110,.6);background:rgba(80,30,30,.7);color:#ffd9d2;font:700 14px/1 inherit">确认显示</button>' +
      '</div></div>';
    document.body.appendChild(mask);
    function close() { mask.remove(); }
    mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
    mask.querySelector('#gs-reveal-cancel').addEventListener('click', close);
    mask.querySelector('#gs-reveal-ok').addEventListener('click', function () {
      close();
      sendReveal(true);
    });
  }

  function toggleReveal() {
    if (revealOn) { sendReveal(false); return; }   // 盖回去，不再确认
    confirmReveal();
  }

  /* ---------- 手机本地摆位：可拖动，横竖屏各存一套 ---------- */
  var posKey = 'ct.gs.pos2.' + (code || 'local');
  var posSets = { portrait: {}, landscape: {} };
  try {
    var raw = JSON.parse(localStorage.getItem(posKey) || 'null');
    if (raw && raw.portrait) posSets = raw;
  } catch (e) { /* noop */ }

  function curSetName() { return rotated ? 'landscape' : 'portrait'; }
  function curSet() { return posSets[curSetName()] || {}; }

  function playerEls() {
    return Array.prototype.slice.call(document.querySelectorAll('#app .player'));
  }

  function savePos() {
    try { localStorage.setItem(posKey, JSON.stringify(posSets)); } catch (e) { /* noop */ }
  }

  /* 父级可能是转过的（圆形排布），位移要换算到父级坐标系 */
  function parentAngle(el) {
    var pe = el && el.parentElement;
    if (!pe) return 0;
    var m = getComputedStyle(pe).transform;
    if (!m || m === 'none') return 0;
    var n = m.replace(/^matrix3?d?\(/, '').replace(/\)$/, '').split(',');
    if (n.length < 4) return 0;
    return Math.atan2(parseFloat(n[1]), parseFloat(n[0]));
  }

  /* 拖动时要把屏幕位移换算到「应用自身坐标系」：父级旋转 + 整页旋转 */
  function totalAngle(el) {
    var a = parentAngle(el);
    if (rotated) a += Math.PI / 2;
    return a;
  }

  /* 备忘标记：
     官方的「＋」和已有标记都由我们自己画，位置严格排在
     「大头像 → 圆心」这条线上：先排已有标记，最后是「＋」。 */

  function ensurePlusLayer() {
    var layer = document.getElementById('ct-plus-layer');
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'ct-plus-layer';
      layer.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:2147482000';
      document.body.appendChild(layer);
    }
    return layer;
  }

  function makePlus(official) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ct-plus';
    btn.textContent = '＋';
    btn.style.cssText = [
      'position:absolute', 'width:26px', 'height:26px', 'padding:0',
      'border-radius:50%', 'border:1px solid rgba(200,170,255,.85)',
      'background:rgba(96,70,150,.92)', 'color:#fff',
      'font:600 15px/1 -apple-system,sans-serif', 'line-height:24px',
      'box-shadow:0 4px 12px -4px #000', 'pointer-events:auto',
      '-webkit-tap-highlight-color:transparent'
    ].join(';');
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      hideLayerBriefly();
      if (official) official.click();
    });
    return btn;
  }

  /* 自绘的备忘标记：照官方画成「圆形 token + 底下小字」，
     横屏时整枚跟着页面转 90°，不会「立着」。 */
  function chipRotate(el) {
    el.style.transform = rotated ? 'rotate(90deg)' : '';
  }

  function makeChip(src) {
    var chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'ct-rem';
    chip.style.cssText = [
      'position:absolute', 'z-index:2147482000',
      'display:flex', 'flex-direction:column', 'align-items:center', 'gap:2px',
      'padding:0', 'background:none', 'border:0',
      'pointer-events:auto', '-webkit-tap-highlight-color:transparent',
      'transform-origin:50% 50%'
    ].join(';');
    var face = document.createElement('i');
    face.className = 'ct-rem-icon';
    face.style.cssText = [
      'width:22px', 'height:22px', 'border-radius:50%', 'display:block',
      'background-color:#4a3560', 'background-size:cover', 'background-position:center',
      'border:1px solid rgba(217,185,120,.8)',
      'box-shadow:0 4px 10px -4px #000, inset 0 0 0 1px rgba(255,255,255,.06)'
    ].join(';');
    var cap = document.createElement('span');
    cap.className = 'ct-rem-text';
    cap.style.cssText = [
      'max-width:52px', 'overflow:hidden', 'text-overflow:ellipsis', 'white-space:nowrap',
      'font:600 8px/1.1 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif',
      'color:#f2e6c8', 'text-shadow:0 1px 3px #000, 0 0 6px #000'
    ].join(';');
    chip.appendChild(face);
    chip.appendChild(cap);
    chip.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      hideLayerBriefly();
      if (chip._src) chip._src.click();
    });
    return chip;
  }

  function chipIcon(chip, src) {
    var rid = '';
    Array.prototype.forEach.call(src.classList, function (c) {
      if (c !== 'reminder' && !/^ct-/.test(c)) rid = c;
    });
    var url = rid ? ('/gs/oss/data_file/clocktower/role_icon/' + rid + '.png') : '';
    var face = chip.querySelector('.ct-rem-icon');
    var cap = chip.querySelector('.ct-rem-text');
    if (face) {
      if (url) {
        if (chip.dataset.icon !== url) {
          face.style.backgroundImage = 'url("' + url + '")';
          chip.dataset.icon = url;
        }
      } else {
        face.style.backgroundImage = '';
      }
    }
    var label = (src.textContent || '').trim().replace(/\s+/g, ' ') || '标记';
    if (cap && cap.textContent !== label) cap.textContent = label;
    chip.title = label;
  }

  var layerHideUntil = 0;
  function hideLayerBriefly() {
    layerHideUntil = Date.now() + 1200;      // 只遮一下点击瞬间，很快就回来
    var l = document.getElementById('ct-plus-layer');
    if (l) l.style.display = 'none';
  }

  /* 官方「选择备忘标记」弹窗真的开着时才算（关掉后立刻恢复显示） */
  function pickerOpen() {
    var els = document.querySelectorAll('#app div, #app section');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.children.length > 60) continue;
      var cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') < 0.2) continue;
      if (parseInt(cs.zIndex, 10) < 50) continue;
      var txt = el.textContent || '';
      if (txt.indexOf('选择一个备忘标记') < 0) continue;
      var r = el.getBoundingClientRect();
      if (r.width > 120 && r.height > 120) return true;
    }
    return false;
  }

  function anyModalOpen() {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var nodes = document.querySelectorAll('#app div, #app section, #app ul');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.closest && el.closest('#ct-plus-layer')) continue;
      var cs = getComputedStyle(el);
      if (cs.position !== 'fixed' && cs.position !== 'absolute') continue;
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') < 0.2) continue;
      var z = parseInt(cs.zIndex, 10);
      if (!(z > 100)) continue;
      var r = el.getBoundingClientRect();
      if (r.width * r.height < vw * vh * 0.18) continue;   // 小浮层不算
      return true;
    }
    return false;
  }

  function positionReminders() {
    var ul = document.querySelector('#app ul.circle');
    var layer = document.getElementById('ct-plus-layer');
    /* 弹出「添加标记」之类的窗口时，把自己的层收起来，别盖住它 */
    if (layer) {
      var hide = pickerOpen() || anyModalOpen() || Date.now() < layerHideUntil;
      if (!hide) layerHideUntil = 0;
      layer.style.display = hide ? 'none' : 'block';
    }
    if (!ul) return;
    layer = ensurePlusLayer();
    var lis = Array.prototype.slice.call(ul.children);

    var cr = ul.getBoundingClientRect();
    var cx = cr.left + cr.width / 2;
    var cy = cr.top + cr.height / 2;

    /* 清理已经失效的克隆 / ＋（只清自己那两类，别误删） */
    Array.prototype.slice.call(layer.children).forEach(function (node) {
      if (node.classList.contains('ct-rem')) {
        if (!node._src || !document.body.contains(node._src)) node.remove();
      } else if (node.classList.contains('ct-plus')) {
        if (!node._li || !document.body.contains(node._li)) node.remove();
      }
    });

    lis.forEach(function (li) {
      var player = li.querySelector('.player');
      var official = li.querySelector('.reminder.add');
      if (!player) return;

      var pr = player.getBoundingClientRect();
      var px = pr.left + pr.width / 2;
      var py = pr.top + pr.height / 2;
      var dx = cx - px;
      var dy = cy - py;
      var len = Math.sqrt(dx * dx + dy * dy) || 1;
      var ux = dx / len;
      var uy = dy / len;

      var rems = Array.prototype.slice.call(li.querySelectorAll('.reminder:not(.add)'));
      var step = 34;
      var dist = pr.width / 2 + 16;

      /* 已有标记：隐藏原件，用克隆排线 */
      rems.forEach(function (r, k) {
        r.style.visibility = 'hidden';
        r.style.pointerEvents = 'none';
        var c = r._ctClone;
        if (!c) {
          c = makeChip(r);
          r._ctClone = c;
          layer.appendChild(c);
        }
        c._src = r;
        chipIcon(c, r);
        var w = c.offsetWidth || 30;
        var h = c.offsetHeight || 30;
        var d = dist + k * step;
        chipRotate(c);
        c.style.left = Math.round(px + ux * d - w / 2) + 'px';
        c.style.top = Math.round(py + uy * d - 11) + 'px';
      });

      /* 「＋」排在标记之后，继续朝圆心 */
      if (official) {
        official.style.visibility = 'hidden';
        official.style.pointerEvents = 'none';
        if (!li._ctPlus) {
          li._ctPlus = makePlus(official);
          li._ctPlus._li = li;
          layer.appendChild(li._ctPlus);
        }
        var d2 = dist + rems.length * step;
        chipRotate(li._ctPlus);
        li._ctPlus.style.left = Math.round(px + ux * d2 - 13) + 'px';
        li._ctPlus.style.top = Math.round(py + uy * d2 - 13) + 'px';
      }
    });

  }

  var remTick = null;
  function scheduleReminders() {
    if (remTick) return;
    remTick = requestAnimationFrame(function () {
      remTick = null;
      positionReminders();
    });
  }

  function applySavedPos() {
    var set = curSet();
    playerEls().forEach(function (el, i) {
      var p = set[i];
      if (!p) { el.style.left = ''; el.style.top = ''; return; }
      el.style.left = p.x + 'px';
      el.style.top = p.y + 'px';
      el.style.zIndex = '3';
    });
    scheduleReminders();
  }

  /* 切换横竖屏：先存当前，再套另一套；另一套没有就复位 */
  function switchPosSet() {
    playerEls().forEach(function (el) {
      el.style.left = '';
      el.style.top = '';
      el.style.zIndex = '';
    });
    applySavedPos();
    scheduleReminders();
  }

  var suppressClickUntil = 0;
  var dragging = null;

  function beginDrag(el, ev) {
    var i = playerEls().indexOf(el);
    if (i < 0) return;
    var base = curSet()[i] || { x: 0, y: 0 };
    var rr = el.getBoundingClientRect();
    dragging = {
      el: el,
      index: i,
      startX: ev.clientX,
      startY: ev.clientY,
      startCX: rr.left + rr.width / 2,
      startCY: rr.top + rr.height / 2,
      baseX: base.x,
      baseY: base.y,
      angle: totalAngle(el),
      moved: false,
      pointerId: ev.pointerId
    };
  }

  function moveDrag(ev) {
    if (!dragging) return;
    var dx = ev.clientX - dragging.startX;
    var dy = ev.clientY - dragging.startY;
    if (!dragging.moved && Math.abs(dx) + Math.abs(dy) > 6) {
      dragging.moved = true;
      if (dragging.pointerId != null) {
        try { dragging.el.setPointerCapture(dragging.pointerId); } catch (e) { /* noop */ }
      }
    }
    if (!dragging.moved) return;

    /* 把屏幕上的位移换算成父级坐标，否则转过的座位会反向移动 */
    var a = -dragging.angle;
    var lx = dx * Math.cos(a) - dy * Math.sin(a);
    var ly = dx * Math.sin(a) + dy * Math.cos(a);

    /* 允许拖到全屏：只把最终位置限制在屏幕内（留 34px 边距） */
    var margin = 34;
    var targetX = dragging.startCX + dx;
    var targetY = dragging.startCY + dy;
    targetX = Math.max(margin, Math.min(window.innerWidth - margin, targetX));
    targetY = Math.max(margin, Math.min(window.innerHeight - margin, targetY));
    dx = targetX - dragging.startCX;
    dy = targetY - dragging.startCY;
    lx = dx * Math.cos(a) - dy * Math.sin(a);
    ly = dx * Math.sin(a) + dy * Math.cos(a);

    dragging.el.style.left = Math.round(dragging.baseX + lx) + 'px';
    dragging.el.style.top = Math.round(dragging.baseY + ly) + 'px';
    dragging.el.style.zIndex = '9';
    scheduleReminders();
  }

  function endDrag() {
    if (!dragging) return;
    var d = dragging;
    dragging = null;
    if (!d.moved) { d.el.style.zIndex = ''; return; }
    var set = curSet();
    set[d.index] = { x: parseInt(d.el.style.left, 10) || 0, y: parseInt(d.el.style.top, 10) || 0 };
    posSets[curSetName()] = set;
    savePos();
    d.el.style.zIndex = '3';
    suppressClickUntil = Date.now() + 400;
  }

  function hookDrag() {
    playerEls().forEach(function (el) {
      if (el.dataset.ctDrag) return;
      el.dataset.ctDrag = '1';
      el.style.touchAction = 'none';
      el.addEventListener('pointerdown', function (ev) {
        if (ev.button && ev.button !== 0) return;
        beginDrag(el, ev);
      });
      el.addEventListener('pointermove', moveDrag);
      el.addEventListener('pointerup', endDrag);
      el.addEventListener('pointercancel', endDrag);
    });
  }

  document.addEventListener('click', function (ev) {
    if (Date.now() < suppressClickUntil) {
      ev.stopPropagation();
      ev.preventDefault();
    }
  }, true);

  var posObserver = null;
  /* ---------- 右侧浮动按钮：提示独立，其余收进「更多」 ---------- */
  var BTN_BASE = [
    'position:absolute',
    'right:14px',
    'z-index:2147483000',
    'pointer-events:auto',
    '-webkit-tap-highlight-color:transparent',
    'box-shadow:0 10px 26px -10px #000',
    '-webkit-backdrop-filter:blur(6px)',
    'backdrop-filter:blur(6px)',
    'font:600 13px/1 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif',
    'letter-spacing:.06em'
  ].join(';');

  function mkBtn(id, label, extra) {
    var b = document.createElement('button');
    b.id = id;
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = BTN_BASE + ';' + (extra || '');
    return b;
  }

  /* 提示：单独一个显眼按钮 */
  function hintButton() {
    if (document.getElementById('gs-hint')) return;
    var b = mkBtn('gs-hint', '提示', [
      'bottom:calc(16px + env(safe-area-inset-bottom))',
      'padding:11px 17px',
      'border-radius:99px',
      'border:1px solid rgba(204,4,255,.5)',
      'background:rgba(28,16,34,.88)',
      'color:#e9d5ff'
    ].join(';'));
    b.setAttribute('aria-label', '打开信息提示');
    b.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      openHint();
    });
    toolsLayer().appendChild(b);
  }

  /* 其余按钮：收进「更多」面板 */
  function moreButton() {
    if (document.getElementById('gs-more')) return;
    var layer = toolsLayer();

    var panel = document.createElement('div');
    panel.id = 'gs-more-panel';
    panel.style.cssText = [
      'position:absolute',
      'right:14px',
      'bottom:calc(112px + env(safe-area-inset-bottom))',
      'z-index:2147483000',
      'display:none',
      'flex-direction:column',
      'gap:8px',
      'align-items:flex-end',
      'pointer-events:auto'
    ].join(';');
    layer.appendChild(panel);

    function close() {
      panel.style.display = 'none';
      toggle.textContent = '更多';
    }

    function item(id, label, onClick) {
      var b = mkBtn(id, label, [
        'position:relative',
        'right:0',
        'padding:11px 16px',
        'border-radius:12px',
        'border:1px solid rgba(226,200,150,.45)',
        'background:rgba(22,17,12,.92)',
        'color:#f0e2c4',
        'box-shadow:none'
      ].join(';'));
      b.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        close();
        onClick(b);
      });
      panel.appendChild(b);
      return b;
    }

    item('gs-add-seat', '＋ 座位', function () {
      var app = document.getElementById('app');
      if (app) app.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));
    });

    item('gs-deal', '下发身份', function () {
      var q = [];
      if (hasRoom) q.push('room=' + encodeURIComponent(code));
      var sq = scriptQuery().replace(/^\?/, '');
      if (sq) q.push(sq);
      openOverlay('/deal' + (q.length ? '?' + q.join('&') : ''));
    });

    item('gs-reveal', '显示身份', function () { toggleReveal(); });
    item('gs-reset', '复位头像', function () { resetPos(); });
    item('gs-rotate', '旋转横屏', function () { toggleRotate(); });
    item('gs-home', '回首页', function () { location.href = '/'; });

    var toggle = mkBtn('gs-more', '更多', [
      'bottom:calc(64px + env(safe-area-inset-bottom))',
      'padding:11px 17px',
      'border-radius:99px',
      'border:1px solid rgba(226,200,150,.45)',
      'background:rgba(22,17,12,.88)',
      'color:#f0e2c4'
    ].join(';'));
    toggle.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (panel.style.display === 'flex') close();
      else { panel.style.display = 'flex'; toggle.textContent = '收起'; }
    });
    layer.appendChild(toggle);

    window.__refreshRevealItem = function () {
      var b = document.getElementById('gs-reveal');
      if (!b) return;
      b.textContent = revealOn ? '盖住身份' : '显示身份';
      b.style.borderColor = revealOn ? 'rgba(220,120,110,.7)' : 'rgba(226,200,150,.45)';
      b.style.color = revealOn ? '#ffd9d2' : '#f0e2c4';
    };
  }

  /* 触屏设备：提示独立显示，其余折叠进「更多」 */
  function setupButtons() {
    if (!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches)) return;
    hintButton();
    moreButton();
    /* 尽早开始预加载：不等图片全部加载完（官方素材很大） */
    setTimeout(preloadHint, 300);
    window.addEventListener('load', function () { setTimeout(preloadHint, 60); });
    if (window.__refreshRevealItem) window.__refreshRevealItem();
  }

  function watchPlayers() {
    var box = document.querySelector('#app .players') || document.querySelector('#app .list') ||
      (document.querySelector('#app .player') || {}).parentElement;
    if (!box) { setTimeout(watchPlayers, 600); return; }
    hookDrag();
    applySavedPos();
    if (posObserver) posObserver.disconnect();
    posObserver = new MutationObserver(function () {
      hookDrag();
      applySavedPos();
    });
    posObserver.observe(box, { childList: true, subtree: false });
  }

  function resetPos() {
    posSets[curSetName()] = {};
    savePos();
    playerEls().forEach(function (el) {
      el.style.left = '';
      el.style.top = '';
      el.style.zIndex = '';
    });
    scheduleReminders();
  }

  /* ---------- 横屏：整页旋转 90° ---------- */
  var rotated = false;
  var rotateRestoreTimer = null;
  function toggleRotate() {
    var app = document.getElementById('app');
    if (!app) return;
    rotated = !rotated;

    /* 关掉 #app 的过渡：旋转 + 换宽高要立刻生效，不要等 1 秒动画 */
    app.style.transition = 'none';
    clearTimeout(rotateRestoreTimer);
    rotateRestoreTimer = setTimeout(function () { app.style.transition = ''; }, 160);

    if (rotated) {
      var vw = window.innerWidth;
      var vh = window.innerHeight;
      app.style.position = 'fixed';
      app.style.top = '0';
      app.style.left = '0';
      app.style.width = vh + 'px';
      app.style.height = vw + 'px';
      app.style.transformOrigin = '0 0';
      app.style.transform = 'translateX(' + vw + 'px) rotate(90deg)';
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
    } else {
      app.style.position = '';
      app.style.top = '';
      app.style.left = '';
      app.style.width = '';
      app.style.height = '';
      app.style.transformOrigin = '';
      app.style.transform = '';
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
    }
    rotateToolsLayer();
    rotateOverlay();
    var b = document.getElementById('gs-rotate');
    if (b) b.classList.toggle('on', rotated);
    void app.offsetWidth;      // 强制同步布局，尺寸立刻生效
    setTimeout(switchPosSet, 60);
  }

  /* 小工具按钮（旋转 / 跟随） */
  function openHint() {
    var q = scriptQuery().replace(/^\?/, '');
    var parts = [];
    if (hasRoom) parts.push('room=' + encodeURIComponent(code));
    if (q) parts.push(q);
    openOverlay('/xrh' + (parts.length ? '?' + parts.join('&') : ''));
  }

  if (hasRoom) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupButtons);
  else setupButtons();
  adoptRoomIfNeeded();

  /* 触屏设备：补上有用的浮层按钮（与有没有房间码无关） */
  /* 反向同步：房间里的「座位 → 角色」如果和魔典不一致（比如刚用下发系统抽过），
     就把房间的角色写回魔典的 store，魔典界面当场刷新。 */
  var pullInflight = false;
  var overlayOpen = false;

  function pullRoles() {
    if (!hasRoom || pullInflight || overlayOpen) return;
    var st = getStore();
    if (!st) return;
    pullInflight = true;
    fetch('/api/room/' + code, { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        pullInflight = false;
        if (d && d.doc) {
          var rv = !!d.doc.reveal;
          if (rv !== revealOn) { revealOn = rv; refreshRevealLabel(); }
        }
        var list = (d && d.doc && d.doc.players) || [];
        if (!list.length) return;
        var state = st.state;
        var ps = (state.players && state.players.players) || [];
        var rolesMap = state.roles;
        if (!rolesMap || typeof rolesMap.get !== 'function') return;

        /* 先把所有要改的座位算出来，再一次性提交。
           否则每提交一个都会触发一次 push，把没改完的旧角色写回房间。 */
        /* 座位以魔典自己为准：魔典里删掉的座位不会被房间加回来，
           房间多出来的座位也不参与回写（手机和平板各摆各的） */
        var changes = [];
        list.slice(0, ps.length).forEach(function (rp) {
          if (!rp.character) return;                 // 房间里没角色就不动魔典
          var sp = ps[rp.seat - 1];
          if (!sp) return;
          var have = sp.role && sp.role.id ? sp.role.id : null;
          if (have === rp.character) return;
          var role = rolesMap.get(rp.character);
          if (!role) return;
          changes.push({ player: sp, role: role });
        });
        if (!changes.length) return;

        applying = true;
        try {
          changes.forEach(function (c) {
            st.commit('players/update', { player: c.player, property: 'role', value: c.role });
          });
        } finally {
          /* 等这一轮 UI 更新完再放开，并强制推送一次，让房间和魔典完全一致 */
          setTimeout(function () {
            applying = false;
            last = '';
            push(true);
          }, 120);
        }
      })
      .catch(function () { pullInflight = false; });
  }

  if (hasRoom) setInterval(pullRoles, 2500);
  setTimeout(watchPlayers, 1200);
  /* 备忘标记可能随时被增删，定期重排一次（克隆是缓存过的，开销很小） */
  setInterval(function () {
    if (document.querySelector('#app ul.circle')) scheduleReminders();
  }, 1200);

  /* 简单提示气泡 */
  var toastTimer = null;
  function toast(anchor, text) {
    var t = document.getElementById('gs-toast') || document.createElement('div');
    t.id = 'gs-toast';
    t.textContent = text;
    t.style.cssText = [
      'position:absolute', 'left:50%', 'transform:translateX(-50%)',
      'bottom:calc(300px + env(safe-area-inset-bottom))',
      'z-index:2147483002', 'padding:8px 14px', 'border-radius:99px',
      'background:rgba(12,10,16,.92)', 'color:#ffeec2',
      'border:1px solid rgba(217,185,120,.4)',
      'font:600 12.5px/1 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif',
      'pointer-events:none', 'transition:opacity .2s', 'opacity:1'
    ].join(';');
    if (!t.parentNode) document.body.appendChild(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.style.opacity = '0'; }, 1200);
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && hasRoom) { push(true); pullRoles(); }
  });
})();
