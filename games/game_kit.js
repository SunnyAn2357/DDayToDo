/* ============================================================================
 * GameKit v1.0 - Shared HiDPI, IME Input, Synth Audio, Juice & Theme Engine
 * For MY 일정관리 V2.8.0 Stealth Mini-Games (100% offline, zero external deps)
 * ============================================================================ */
(function () {
  'use strict';

  /* ── 1. HiDPI Canvas Setup ─────────────────────────────────────────────── */
  function setupHiDPI(canvas, logicalW, logicalH) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(logicalW * dpr);
    canvas.height = Math.round(logicalH * dpr);
    canvas.style.width = logicalW + 'px';
    canvas.style.height = logicalH + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, dpr, width: logicalW, height: logicalH };
  }

  /* ── 2. Theme Sync ─────────────────────────────────────────────────────── */
  function initTheme(onChange) {
    const qs = new URLSearchParams(location.search);
    const apply = (dark) => {
      document.body.classList.toggle('dark', !!dark);
      if (typeof onChange === 'function') {
        try { onChange(!!dark); } catch (_) {}
      }
    };
    if (qs.get('theme') === 'dark') apply(true);
    window.__stealthSetTheme = apply;
    window.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'theme') apply(!!e.data.dark);
    });
    return {
      isDark: () => document.body.classList.contains('dark'),
      set: apply
    };
  }

  /* ── 3. Stealth Escape Helper ──────────────────────────────────────────── */
  function triggerEscape() {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'stealth-escape' }, '*');
      }
    } catch (_) {}
    try {
      if (window.chrome && window.chrome.webview) {
        window.chrome.webview.postMessage(JSON.stringify({ type: 'stealth-escape' }));
      }
    } catch (_) {}
  }

  /* ── 4. Physical-Key (IME-Safe) Input Manager ──────────────────────────── */
  function createInput(opts) {
    opts = opts || {};
    const preventCodes = new Set(opts.preventCodes || [
      'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'
    ]);
    const allowPause = opts.allowPause !== false;
    const isLanFn = typeof opts.isLan === 'function' ? opts.isLan : () => !!(window.LanGame && window.LanGame.isLan);
    const held = Object.create(null);
    const pressedMap = Object.create(null);
    const keyBuffers = Object.create(null); // code -> expireMs

    function isTextTarget(t) {
      if (!t) return false;
      const tag = (t.tagName || '').toUpperCase();
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
    }

    function onKeyDown(e) {
      const code = e.code || e.key;
      if (e.key === 'Escape' || code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        triggerEscape();
        return;
      }
      if (isTextTarget(e.target)) return;
      if (allowPause && code === 'KeyP' && !isLanFn()) {
        if (window.LanGame && typeof window.LanGame.setPaused === 'function') {
          window.LanGame.setPaused(!window.LanGame.isPaused);
        }
        return;
      }
      if (preventCodes.has(code)) e.preventDefault();
      if (!held[code]) {
        pressedMap[code] = true;
        keyBuffers[code] = performance.now() + 140;
      }
      held[code] = true;
      if (typeof opts.onKeyDown === 'function') opts.onKeyDown(code, e);
    }

    function onKeyUp(e) {
      const code = e.code || e.key;
      held[code] = false;
      if (typeof opts.onKeyUp === 'function') opts.onKeyUp(code, e);
    }

    function clear() {
      for (const k in held) delete held[k];
      for (const k in pressedMap) delete pressedMap[k];
      for (const k in keyBuffers) delete keyBuffers[k];
    }

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clear);

    return {
      down: function () {
        for (let i = 0; i < arguments.length; i++) {
          if (held[arguments[i]]) return true;
        }
        return false;
      },
      pressed: function () {
        for (let i = 0; i < arguments.length; i++) {
          if (pressedMap[arguments[i]]) return true;
        }
        return false;
      },
      buffered: function () {
        const now = performance.now();
        for (let i = 0; i < arguments.length; i++) {
          if ((keyBuffers[arguments[i]] || 0) >= now) return true;
        }
        return false;
      },
      consumeBuffer: function () {
        for (let i = 0; i < arguments.length; i++) {
          delete keyBuffers[arguments[i]];
        }
      },
      endFrame: function () {
        for (const k in pressedMap) delete pressedMap[k];
      },
      clear,
      rawHeld: held,
      destroy: function () {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', clear);
      }
    };
  }

  /* ── 5. Procedural Web Audio Synth Engine ──────────────────────────────── */
  function readSavedMute() {
    try {
      const v = window.localStorage.getItem('g_muted');
      return v === null ? true : (v === '1');
    } catch (_) { return true; }
  }
  function saveMute(v) {
    try { window.localStorage.setItem('g_muted', v ? '1' : '0'); } catch (_) {}
  }
  let _muted = readSavedMute();
  let _actx = null;
  let _master = null;
  let _noiseBuf = null;
  const _muteListeners = [];

  function ensureCtx() {
    if (_muted || (window.LanGame && window.LanGame.isPaused)) return null;
    try {
      if (!_actx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        _actx = new AC();
        _master = _actx.createGain();
        _master.gain.value = 0.7;
        _master.connect(_actx.destination);
      }
      if (_actx.state === 'suspended') _actx.resume().catch(() => {});
      return _actx;
    } catch (_) { return null; }
  }

  function getNoiseBuffer(ctx) {
    if (_noiseBuf) return _noiseBuf;
    const len = ctx.sampleRate * 0.6;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    _noiseBuf = buf;
    return buf;
  }

  function tone(freq, freqEnd, dur, type, vol, delay) {
    const ctx = ensureCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + (delay || 0);
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type || 'triangle';
      o.frequency.setValueAtTime(Math.max(30, freq), t0);
      if (freqEnd && freqEnd !== freq) {
        o.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t0 + dur);
      }
      g.gain.setValueAtTime(Math.max(0.001, vol || 0.08), t0);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
      o.connect(g);
      g.connect(_master);
      o.start(t0);
      o.stop(t0 + dur + 0.01);
    } catch (_) {}
  }

  function noise(dur, filterFreq, vol, type, delay) {
    const ctx = ensureCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + (delay || 0);
      const src = ctx.createBufferSource();
      src.buffer = getNoiseBuffer(ctx);
      const flt = ctx.createBiquadFilter();
      flt.type = type || 'lowpass';
      flt.frequency.setValueAtTime(filterFreq || 900, t0);
      flt.frequency.exponentialRampToValueAtTime(Math.max(80, (filterFreq || 900) * 0.25), t0 + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol || 0.09, t0);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(_master);
      src.start(t0);
      src.stop(t0 + dur + 0.01);
    } catch (_) {}
  }

  function notifyMute() {
    _muteListeners.forEach((fn) => { try { fn(_muted); } catch (_) {} });
  }

  if (window.LanGame) {
    if (typeof window.LanGame.onMute === 'function') {
      // Only silence temporarily when hidden/paused; never overwrite user's saved mute preference
      window.LanGame.onMute(() => {
        if (_actx && _actx.state === 'running') _actx.suspend().catch(() => {});
      });
    }
    if (typeof window.LanGame.onPause === 'function') {
      window.LanGame.onPause((paused) => {
        if (paused) {
          if (_actx && _actx.state === 'running') _actx.suspend().catch(() => {});
        } else if (!_muted) {
          if (_actx && _actx.state === 'suspended') _actx.resume().catch(() => {});
        }
      });
    }
  }

  const Audio = {
    get muted() { return _muted; },
    setMuted(v) { _muted = !!v; saveMute(_muted); notifyMute(); },
    toggle() { _muted = !_muted; saveMute(_muted); notifyMute(); return _muted; },
    bindButton(btn, labelOn, labelOff) {
      if (!btn) return;
      const sync = () => {
        btn.textContent = _muted ? (labelOff || '음소거') : (labelOn || '소리ON');
      };
      sync();
      btn.addEventListener('click', () => { Audio.toggle(); sync(); });
      _muteListeners.push(sync);
    },
    tone,
    noise,
    jump() { tone(240, 560, 0.11, 'sine', 0.075); },
    bounce() { tone(190, 620, 0.14, 'triangle', 0.09); },
    coin(combo) {
      const base = 660 * Math.pow(1.06, Math.min(10, combo || 0));
      tone(base, base * 1.15, 0.06, 'triangle', 0.07);
      tone(base * 1.5, base * 1.55, 0.11, 'sine', 0.06, 0.055);
    },
    hit(heavy) {
      noise(heavy ? 0.14 : 0.08, heavy ? 520 : 1200, heavy ? 0.16 : 0.09, 'lowpass');
      tone(heavy ? 150 : 220, 55, heavy ? 0.15 : 0.08, 'sawtooth', heavy ? 0.11 : 0.07);
    },
    explosion() {
      noise(0.42, 680, 0.2, 'lowpass');
      tone(120, 32, 0.36, 'sawtooth', 0.12);
    },
    shoot(kind) {
      if (kind === 'laser') tone(980, 260, 0.09, 'sawtooth', 0.05);
      else if (kind === 'shotgun') { noise(0.14, 1400, 0.14, 'bandpass'); tone(180, 70, 0.1, 'square', 0.07); }
      else if (kind === 'cannon') { noise(0.24, 520, 0.18, 'lowpass'); tone(160, 48, 0.2, 'sawtooth', 0.1); }
      else { tone(720, 280, 0.055, 'square', 0.038); }
    },
    bubble() { tone(310, 680, 0.08, 'sine', 0.065); },
    pop(chain) {
      const f = 520 + Math.min(600, (chain || 0) * 90);
      tone(f, f * 1.65, 0.075, 'sine', 0.08);
      noise(0.04, 2400, 0.05, 'highpass');
    },
    parry() {
      tone(1180, 1760, 0.09, 'triangle', 0.09);
      tone(880, 1320, 0.14, 'sine', 0.07, 0.02);
    },
    cardSlam() {
      noise(0.07, 900, 0.14, 'bandpass');
      tone(190, 95, 0.06, 'triangle', 0.1);
    },
    stoneClick() {
      noise(0.03, 1800, 0.09, 'bandpass');
      tone(520, 240, 0.035, 'triangle', 0.08);
    },
    powerup() {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, f * 1.02, 0.09, 'triangle', 0.07, i * 0.055));
    },
    step() { tone(120 + Math.random() * 40, 80, 0.03, 'triangle', 0.02); },
    clearFanfare() {
      [523, 659, 784, 659, 1046].forEach((f, i) => tone(f, f, i === 4 ? 0.28 : 0.1, 'triangle', 0.085, i * 0.09));
    },
    gameOver() {
      [392, 349, 311, 247].forEach((f, i) => tone(f, f * 0.94, 0.2, 'sawtooth', 0.065, i * 0.14));
    }
  };

  /* ── 6. Game Juice: Particles, Rings, Floats & Camera ──────────────────── */
  function createParticles() {
    const list = [];
    return {
      list,
      burst(x, y, color, count, opts) {
        opts = opts || {};
        const spd = opts.speed || 3.4;
        const life = opts.life || 24;
        const size = opts.size || 3.2;
        const grav = opts.gravity !== undefined ? opts.gravity : 0.12;
        const shape = opts.shape || 'circle';
        for (let i = 0; i < (count || 10); i++) {
          const a = opts.angle !== undefined
            ? opts.angle + (Math.random() - 0.5) * (opts.spread || 1.2)
            : Math.random() * Math.PI * 2;
          const v = (0.35 + Math.random() * 0.85) * spd;
          list.push({
            x, y,
            vx: Math.cos(a) * v,
            vy: Math.sin(a) * v + (opts.vyBias || -0.5),
            life: life * (0.65 + Math.random() * 0.55),
            maxLife: life,
            size: size * (0.6 + Math.random() * 0.7),
            color, grav, shape,
            rot: Math.random() * Math.PI * 2,
            vr: (Math.random() - 0.5) * 0.25
          });
        }
      },
      ring(x, y, color, radius, life) {
        list.push({
          x, y, vx: 0, vy: 0, life: life || 18, maxLife: life || 18,
          size: radius || 34, color, grav: 0, shape: 'ring'
        });
      },
      confetti(w, count) {
        const cols = ['#facc15', '#38bdf8', '#fb7185', '#4ade80', '#c084fc', '#fb923c'];
        for (let i = 0; i < (count || 42); i++) {
          list.push({
            x: Math.random() * w, y: -10 - Math.random() * 40,
            vx: (Math.random() - 0.5) * 3.2,
            vy: 1.5 + Math.random() * 2.5,
            life: 110 + Math.random() * 60, maxLife: 160,
            size: 5 + Math.random() * 4,
            color: cols[i % cols.length],
            grav: 0.04, shape: 'rect',
            rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.18
          });
        }
      },
      update() {
        for (let i = list.length - 1; i >= 0; i--) {
          const p = list[i];
          p.x += p.vx;
          p.y += p.vy;
          p.vy += p.grav;
          if (p.vr) p.rot += p.vr;
          p.life--;
          if (p.life <= 0) list.splice(i, 1);
        }
      },
      draw(ctx) {
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          const a = Math.max(0, Math.min(1, p.life / p.maxLife));
          ctx.save();
          ctx.globalAlpha = a;
          if (p.shape === 'ring') {
            const prog = 1 - a;
            ctx.strokeStyle = p.color;
            ctx.lineWidth = Math.max(1, 3.5 * a);
            ctx.beginPath();
            ctx.arc(p.x, p.y, 4 + p.size * prog, 0, Math.PI * 2);
            ctx.stroke();
          } else if (p.shape === 'rect') {
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot || 0);
            ctx.fillStyle = p.color;
            ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
          } else {
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, Math.max(0.8, p.size * a), 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      },
      clear() { list.length = 0; }
    };
  }

  function createFloats() {
    const list = [];
    return {
      list,
      add(x, y, text, color, size, life) {
        list.push({
          x, y, text,
          color: color || '#fde047',
          size: size || 12,
          life: life || 44,
          maxLife: life || 44
        });
      },
      update() {
        for (let i = list.length - 1; i >= 0; i--) {
          const f = list[i];
          f.y -= 0.72;
          f.life--;
          if (f.life <= 0) list.splice(i, 1);
        }
      },
      draw(ctx) {
        for (let i = 0; i < list.length; i++) {
          const f = list[i];
          const a = Math.max(0, Math.min(1, f.life / (f.maxLife * 0.55)));
          const pop = f.life > f.maxLife - 8 ? 1 + (f.maxLife - f.life) * 0.03 : 1;
          ctx.save();
          ctx.globalAlpha = a;
          ctx.translate(f.x, f.y);
          ctx.scale(pop, pop);
          ctx.font = '700 ' + f.size + 'px "Pretendard","Malgun Gothic",sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(15,23,42,0.78)';
          ctx.strokeText(f.text, 0, 0);
          ctx.fillStyle = f.color;
          ctx.fillText(f.text, 0, 0);
          ctx.restore();
        }
      },
      clear() { list.length = 0; }
    };
  }

  function createCamera() {
    let shakeAmt = 0;
    let stopFrames = 0;
    return {
      shake(power) { shakeAmt = Math.max(shakeAmt, power || 4); },
      hitStop(frames) { stopFrames = Math.max(stopFrames, frames || 3); },
      consumeStop() {
        if (stopFrames > 0) { stopFrames--; return true; }
        return false;
      },
      update() {
        if (shakeAmt > 0.15) shakeAmt *= 0.84;
        else shakeAmt = 0;
      },
      apply(ctx) {
        if (shakeAmt > 0) {
          ctx.translate((Math.random() - 0.5) * shakeAmt * 2, (Math.random() - 0.5) * shakeAmt * 2);
        }
      },
      reset() { shakeAmt = 0; stopFrames = 0; }
    };
  }

  /* ── 7. Rounded Rect Polyfill Helper ───────────────────────────────────── */
  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  window.GameKit = {
    version: '1.0.0',
    setupHiDPI,
    initTheme,
    triggerEscape,
    createInput,
    Audio,
    Juice: {
      createParticles,
      createFloats,
      createCamera
    },
    roundRectPath
  };
})();
