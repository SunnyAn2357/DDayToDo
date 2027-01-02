(function () {
  const qs = new URLSearchParams(location.search);
  const isLan = qs.get('lan') === '1';
  const role = qs.get('role') || 'host';
  let seed = parseInt(qs.get('seed') || '0', 10) || Math.floor(Math.random() * 900000 + 10000);
  const peerIp = qs.get('peer') || '';
  let opts = {};
  try { opts = JSON.parse(qs.get('opts') || '{}') || {}; } catch (_) { opts = {}; }

  const msgHandlers = [];
  const sysHandlers = [];
  const muteHandlers = [];
  const pauseHandlers = [];
  let peerPaused = false;
  let stealthPaused = false;
  let disconnected = false;
  let rematchPendingFromPeer = false;
  let rematchPendingFromSelf = false;

  function sendToHost(obj) {
    try {
      if (window.chrome && window.chrome.webview) {
        window.chrome.webview.postMessage(JSON.stringify(obj));
        return;
      }
      if (window.parent && window.parent !== window) {
        const targetOrigin = (window.location.origin && window.location.origin !== 'null') ? window.location.origin : '*';
        window.parent.postMessage({ __lanToHost: true, msg: obj }, targetOrigin);
      }
    } catch (_) {}
  }

  function dispatchHostEvent(ev) {
    if (!ev || typeof ev !== 'object') return;
    if (ev.type === 'lan-game-msg') {
      msgHandlers.forEach(fn => { try { fn(ev.payload); } catch (_) {} });
      return;
    }
    if (ev.type === 'lan-peer-pause') {
      peerPaused = !!ev.paused;
      updatePauseOverlay();
    } else if (ev.type === 'lan-disconnected') {
      disconnected = true;
      peerPaused = false;
      rematchPendingFromPeer = false;
      rematchPendingFromSelf = false;
      updatePauseOverlay();
      setBarStatus('상대 연결 종료', true);
    } else if (ev.type === 'lan-rematch-req') {
      rematchPendingFromPeer = true;
      rematchPendingFromSelf = false;
      updateRematchBtn();
    } else if (ev.type === 'lan-rematch-start') {
      rematchPendingFromPeer = false;
      rematchPendingFromSelf = false;
      if (typeof ev.seed === 'number' && ev.seed > 0) seed = ev.seed;
      updateRematchBtn();
    }
    sysHandlers.forEach(fn => { try { fn(ev); } catch (_) {} });
  }

  let stealthOverlayEl = null;
  function ensureStealthOverlay() {
    if (stealthOverlayEl) return;
    stealthOverlayEl = document.createElement('div');
    stealthOverlayEl.style.cssText =
      'position:fixed;inset:0;background:rgba(15,23,42,0.56);backdrop-filter:blur(2px);' +
      'display:none;align-items:center;justify-content:center;z-index:9998;cursor:pointer;';
    stealthOverlayEl.innerHTML =
      '<div style="background:var(--card,#1e2430);color:var(--text,#e8edf5);border:1px solid var(--border,rgba(226,232,240,.2));' +
      'padding:14px 20px;border-radius:11px;font-size:13px;font-weight:600;box-shadow:0 12px 28px rgba(0,0,0,.38);text-align:center;">' +
      '일시정지됨<br><span style="font-size:11px;font-weight:400;opacity:.75;">화면을 클릭하거나 키를 누르면 이어집니다</span></div>';
    stealthOverlayEl.addEventListener('pointerdown', function () {
      setStealthPaused(false);
    });
    document.body.appendChild(stealthOverlayEl);
  }

  function setStealthPaused(val) {
    const next = !!val;
    if (stealthPaused === next) return;
    stealthPaused = next;
    ensureStealthOverlay();
    if (stealthOverlayEl) stealthOverlayEl.style.display = (stealthPaused && !peerPaused) ? 'flex' : 'none';
    pauseHandlers.forEach(fn => { try { fn(stealthPaused); } catch (_) {} });
  }

  function triggerMute() {
    muteHandlers.forEach(fn => { try { fn(true); } catch (_) {} });
  }

  window.__lanReceive = function (ev) { dispatchHostEvent(ev); };
  window.__stealthPause = function () { setStealthPaused(true); };
  window.__stealthMute = function () { triggerMute(); };

  window.addEventListener('message', function (e) {
    if (!e.data || typeof e.data !== 'object') return;
    if (e.data.__lanFromHost && e.data.event) {
      dispatchHostEvent(e.data.event);
    } else if (e.data.type === 'stealth-pause') {
      setStealthPaused(true);
    } else if (e.data.type === 'stealth-mute') {
      triggerMute();
    }
  });

  window.addEventListener('keydown', function (e) {
    if (stealthPaused && e.key !== 'Escape') {
      setStealthPaused(false);
      if (e.code === 'KeyP' || e.key === 'p' || e.key === 'P') {
        e.stopPropagation();
        e.preventDefault();
      }
    }
  }, true);

  window.__safeStorage = {
    get: function (k, fallback) {
      try { const v = window.localStorage.getItem(k); return v !== null ? v : (fallback !== undefined ? fallback : null); } catch (_) { return fallback !== undefined ? fallback : null; }
    },
    set: function (k, v) {
      try { window.localStorage.setItem(k, String(v)); } catch (_) {}
    }
  };

  // Mulberry32 deterministic PRNG
  function createRng(s) {
    let a = (s >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  let barEl = null, peerTextEl = null, peerFillEl = null, rematchBtnEl = null, pauseOverlayEl = null;

  function updatePauseOverlay() {
    if (!pauseOverlayEl) return;
    pauseOverlayEl.style.display = (peerPaused && !disconnected) ? 'flex' : 'none';
    if (stealthOverlayEl) stealthOverlayEl.style.display = (stealthPaused && !peerPaused) ? 'flex' : 'none';
  }

  function updateRematchBtn() {
    if (!rematchBtnEl) return;
    if (rematchPendingFromPeer) {
      rematchBtnEl.textContent = '재대국 수락';
      rematchBtnEl.style.background = '#4f46e5';
      rematchBtnEl.style.color = '#fff';
      rematchBtnEl.style.borderColor = '#4f46e5';
    } else if (rematchPendingFromSelf) {
      rematchBtnEl.textContent = '요청중...';
      rematchBtnEl.style.background = '';
      rematchBtnEl.style.color = '';
      rematchBtnEl.style.borderColor = '';
    } else {
      rematchBtnEl.textContent = '재대국';
      rematchBtnEl.style.background = '';
      rematchBtnEl.style.color = '';
      rematchBtnEl.style.borderColor = '';
    }
    updateCenterRematch();
  }

  let centerRematchEl = null;
  function ensureCenterRematch() {
    if (centerRematchEl) return;
    centerRematchEl = document.createElement('div');
    centerRematchEl.id = '__lanCenterRematch';
    centerRematchEl.style.cssText =
      'position:fixed;inset:0;display:none;align-items:center;justify-content:center;z-index:9996;' +
      'background:rgba(10,14,22,0.52);backdrop-filter:blur(2px);';
    centerRematchEl.innerHTML =
      '<div style="background:var(--card,#1e2430);color:var(--text,#f8fafc);border:1.5px solid rgba(99,102,241,0.58);' +
      'padding:20px 24px;border-radius:14px;min-width:260px;max-width:90vw;text-align:center;' +
      'box-shadow:0 18px 42px rgba(0,0,0,0.55);font-family:inherit;">' +
      '<div style="font-size:15px;font-weight:700;margin-bottom:6px;">재대국 신청이 왔습니다</div>' +
      '<div style="font-size:12px;opacity:.8;margin-bottom:15px;">수락하면 바로 다음 판을 시작합니다.</div>' +
      '<div style="display:flex;gap:8px;justify-content:center;">' +
      '<button type="button" id="__lanCenterAccept" style="padding:8px 18px;border-radius:8px;border:none;background:#4f46e5;color:#fff;font-size:13px;font-weight:700;cursor:pointer;">재대국 수락</button>' +
      '<button type="button" id="__lanCenterClose" style="padding:8px 14px;border-radius:8px;border:1px solid rgba(148,163,184,0.35);background:transparent;color:inherit;font-size:12.5px;cursor:pointer;">잠시 뒤</button>' +
      '</div></div>';
    document.body.appendChild(centerRematchEl);
    centerRematchEl.querySelector('#__lanCenterAccept').onclick = function () {
      if (disconnected) return;
      rematchPendingFromPeer = false;
      sendToHost({ type: 'lan-rematch-accept' });
      updateRematchBtn();
    };
    centerRematchEl.querySelector('#__lanCenterClose').onclick = function () {
      centerRematchEl.style.display = 'none';
    };
  }
  function updateCenterRematch() {
    ensureCenterRematch();
    if (!centerRematchEl) return;
    centerRematchEl.style.display = (rematchPendingFromPeer && !disconnected) ? 'flex' : 'none';
  }

  function setBarStatus(txt, isWarn) {
    if (!peerTextEl) return;
    peerTextEl.textContent = txt || '';
    peerTextEl.style.color = isWarn ? '#ef4444' : '';
  }

  function setBarProgress(pct) {
    if (!peerFillEl) return;
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
    peerFillEl.style.width = clamped + '%';
  }

  function mountBar(cfg) {
    if (!isLan || barEl) return;
    cfg = cfg || {};
    const style = document.createElement('style');
    style.textContent =
      '.lan-hud{width:100%;max-width:660px;display:flex;align-items:center;gap:6px;padding:5px 9px;margin-bottom:7px;border-radius:9px;' +
      'background:rgba(79,70,229,0.09);border:1px solid rgba(99,102,241,0.32);font-size:11.5px;color:var(--text,#e8edf5);box-sizing:border-box;flex-wrap:wrap;}' +
      '.lan-dot{width:7px;height:7px;border-radius:50%;background:#22c55e;flex-shrink:0;}' +
      '.lan-tag{font-weight:600;color:var(--accent,#818cf8);white-space:nowrap;}' +
      '.lan-peer-txt{flex:1;min-width:110px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;}' +
      '.lan-pbar{width:68px;height:6px;border-radius:99px;background:rgba(148,163,184,0.25);overflow:hidden;flex-shrink:0;display:none;}' +
      '.lan-pbar.show{display:block;}' +
      '.lan-pfill{height:100%;width:0%;background:#6366f1;transition:width .25s ease;}' +
      '.lan-btn{font-family:inherit;font-size:11px;font-weight:500;padding:3px 7px;border-radius:6px;border:1px solid var(--border,rgba(226,232,240,.2));' +
      'background:var(--card,rgba(33,38,50,.9));color:var(--text,#e8edf5);cursor:pointer;width:auto!important;}' +
      '.lan-btn:hover{border-color:var(--accent,#818cf8);color:var(--accent,#818cf8);}' +
      '.lan-pause-ov{position:fixed;inset:0;background:rgba(15,23,42,0.58);backdrop-filter:blur(2px);display:none;align-items:center;justify-content:center;z-index:9999;}' +
      '.lan-pause-box{background:var(--card,#212632);color:var(--text,#e8edf5);border:1px solid var(--border,rgba(226,232,240,.2));' +
      'padding:14px 18px;border-radius:11px;font-size:12.5px;font-weight:500;box-shadow:0 12px 28px rgba(0,0,0,.35);text-align:center;}';
    document.head.appendChild(style);

    barEl = document.createElement('div');
    barEl.className = 'lan-hud';
    const roleLabel = cfg.roleLabel || (role === 'host' ? 'HOST' : 'GUEST');

    const dotEl = document.createElement('span');
    dotEl.className = 'lan-dot';
    const tagEl = document.createElement('span');
    tagEl.className = 'lan-tag';
    tagEl.textContent = 'LAN · ' + roleLabel;
    peerTextEl = document.createElement('span');
    peerTextEl.className = 'lan-peer-txt';
    peerTextEl.id = '__lanPeerTxt';
    peerTextEl.textContent = '상대(' + (peerIp || '-') + ') 연결됨';
    const pbarEl = document.createElement('div');
    pbarEl.className = 'lan-pbar' + (cfg.showProgress ? ' show' : '');
    peerFillEl = document.createElement('div');
    peerFillEl.className = 'lan-pfill';
    peerFillEl.id = '__lanPeerFill';
    pbarEl.appendChild(peerFillEl);
    rematchBtnEl = document.createElement('button');
    rematchBtnEl.type = 'button';
    rematchBtnEl.className = 'lan-btn';
    rematchBtnEl.id = '__lanRematchBtn';
    rematchBtnEl.textContent = '재대국';
    const lobbyBtn = document.createElement('button');
    lobbyBtn.type = 'button';
    lobbyBtn.className = 'lan-btn';
    lobbyBtn.id = '__lanLobbyBtn';
    lobbyBtn.textContent = '로비';

    barEl.append(dotEl, tagEl, peerTextEl, pbarEl, rematchBtnEl, lobbyBtn);

    if (cfg.prependTo) {
      cfg.prependTo.insertBefore(barEl, cfg.prependTo.firstChild);
    } else {
      document.body.insertBefore(barEl, document.body.firstChild);
    }

    rematchBtnEl.onclick = function () {
      if (disconnected) return;
      if (rematchPendingFromPeer) {
        rematchPendingFromPeer = false;
        sendToHost({ type: 'lan-rematch-accept' });
      } else if (!rematchPendingFromSelf) {
        rematchPendingFromSelf = true;
        sendToHost({ type: 'lan-rematch-req' });
        rematchBtnEl.textContent = '요청중...';
      }
    };
    lobbyBtn.onclick = function () {
      sendToHost({ type: 'lan-leave' });
      sendToHost({ type: 'lan-open-lobby' });
    };

    pauseOverlayEl = document.createElement('div');
    pauseOverlayEl.className = 'lan-pause-ov';
    pauseOverlayEl.innerHTML = '<div class="lan-pause-box">상대방이 잠시 화면을 숨겼습니다.<br><span style="font-size:11px;opacity:.75;">복귀하면 자동으로 이어집니다.</span></div>';
    document.body.appendChild(pauseOverlayEl);
  }

  window.LanGame = {
    isLan,
    role,
    get seed() { return seed; },
    peerIp,
    opts,
    rng: createRng,
    send: function (payload) {
      if (!isLan || disconnected) return;
      sendToHost({ type: 'lan-game-send', payload });
    },
    sendHost: sendToHost,
    onMessage: function (fn) { if (typeof fn === 'function') msgHandlers.push(fn); },
    onSystem: function (fn) { if (typeof fn === 'function') sysHandlers.push(fn); },
    onMute: function (fn) { if (typeof fn === 'function') muteHandlers.push(fn); },
    onPause: function (fn) { if (typeof fn === 'function') pauseHandlers.push(fn); },
    setPaused: setStealthPaused,
    mountBar,
    setPeerStatus: setBarStatus,
    setPeerProgress: setBarProgress,
    requestRematch: function () { sendToHost({ type: 'lan-rematch-req' }); },
    acceptRematch: function () { sendToHost({ type: 'lan-rematch-accept' }); },
    leave: function () { sendToHost({ type: 'lan-leave' }); },
    get isPeerPaused() { return peerPaused || stealthPaused; },
    get isPaused() { return peerPaused || stealthPaused; },
    get isDisconnected() { return disconnected; }
  };
})();
