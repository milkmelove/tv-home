/* Drawing Board — shared canvas for the house.
 *
 * Sync: Supabase Realtime Broadcast on channel "tv-draw:<room>" (no table
 * needed — broadcast is ephemeral pub/sub). Every client also keeps the
 * strokes in localStorage, so the board survives a reload, and a client
 * that just joined asks the room for the current board ("hello" -> "state").
 * Same-browser tabs additionally sync over BroadcastChannel, which also
 * serves as the offline fallback when Supabase can't be reached.
 * ?transport=local forces the local-only path (used by the automated tests).
 * Kiosk (TV display mode) is automatic: a TV-sized viewport (>= 1100px
 * wide) hides the toolbar and shows the hint, so the home-screen tile can
 * link to plain draw.html and the board is drawable on a phone but a clean
 * display on the TV. ?kiosk=1 forces kiosk on any screen; ?kiosk=0 forces
 * the toolbar on any screen.
 * ?room=<name> picks a different shared board (default: family).
 *
 * Tools: pen (6 colors incl. gold) and eraser. Eraser strokes are stored
 * as {erase:true} and rendered with destination-out, so they sync exactly
 * like pen strokes. Strokes are drawn with quadratic smoothing through
 * midpoints, so finger drawing looks less jagged. Clear asks first (two
 * taps). Back/Escape returns home (also lets the phone remote's Back
 * button leave the board when it's showing on the TV).
 */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var ROOM = (params.get('room') || 'family').replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'family';
  var KIOSK = params.get('kiosk') === '1' ||
    (params.get('kiosk') !== '0' && window.innerWidth >= 1100);
  var FORCE_LOCAL = params.get('transport') === 'local';
  var LS_KEY = 'tvhome-draw-' + ROOM;
  var CHANNEL = 'tv-draw:' + ROOM;

  var canvas = document.getElementById('board');
  var ctx = canvas.getContext('2d');
  var statusEl = document.getElementById('syncStatus');
  var toolbar = document.getElementById('toolbar');
  if (KIOSK) {
    document.body.classList.add('kiosk');
    document.getElementById('kioskHint').hidden = false;
  }

  var strokes = [];
  var seenIds = {};
  var color = '#ffffff';
  var size = 10;
  var tool = 'pen'; // 'pen' | 'eraser'
  var drawing = false;
  var current = null;
  var lastMid = null; // last midpoint drawn while a stroke is in progress
  var sbClient = null, sbChannel = null, sbReady = false;
  var bc = null; // BroadcastChannel (same-browser tabs + offline fallback)
  var outbox = []; // messages waiting for the Supabase channel to subscribe

  /* ---------- persistence ---------- */
  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(strokes)); } catch (e) {}
  }
  function load() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr)) arr.forEach(function (s) { addStroke(s, true); });
      }
    } catch (e) {}
  }

  /* ---------- rendering (quadratic smoothing through midpoints) ---------- */
  function fitCanvas() {
    var r = canvas.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    redraw();
  }
  function styleStroke(s) {
    if (s.erase) ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = s.erase ? 'rgba(0,0,0,1)' : s.color;
    ctx.lineWidth = Math.max(1, s.size * (window.devicePixelRatio || 1));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }
  function drawStroke(s) {
    if (!s.pts || s.pts.length < 2) return;
    var w = canvas.width, h = canvas.height;
    var pts = s.pts;
    ctx.save();
    styleStroke(s);
    ctx.beginPath();
    ctx.moveTo(pts[0][0] * w, pts[0][1] * h);
    for (var i = 1; i < pts.length - 1; i++) {
      var mx = (pts[i][0] + pts[i + 1][0]) / 2 * w;
      var my = (pts[i][1] + pts[i + 1][1]) / 2 * h;
      ctx.quadraticCurveTo(pts[i][0] * w, pts[i][1] * h, mx, my);
    }
    ctx.lineTo(pts[pts.length - 1][0] * w, pts[pts.length - 1][1] * h);
    ctx.stroke();
    ctx.restore();
  }
  /* Draws just the newest segment of a stroke in progress, using the same
   * midpoint math as drawStroke so the live line matches the final one. */
  function drawLiveSegment(pts) {
    var n = pts.length;
    if (n < 2) return;
    var w = canvas.width, h = canvas.height;
    ctx.save();
    styleStroke(current);
    ctx.beginPath();
    if (n === 2) {
      ctx.moveTo(pts[0][0] * w, pts[0][1] * h);
      ctx.lineTo(pts[1][0] * w, pts[1][1] * h);
      lastMid = [pts[1][0], pts[1][1]];
    } else {
      var p0 = pts[n - 3], p1 = pts[n - 2], p2 = pts[n - 1];
      var mx0 = (p0[0] + p1[0]) / 2 * w, my0 = (p0[1] + p1[1]) / 2 * h;
      var mx1 = (p1[0] + p2[0]) / 2 * w, my1 = (p1[1] + p2[1]) / 2 * h;
      ctx.moveTo(lastMid ? lastMid[0] * w : mx0, lastMid ? lastMid[1] * h : my0);
      ctx.quadraticCurveTo(p1[0] * w, p1[1] * h, mx1, my1);
      lastMid = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
    }
    ctx.stroke();
    ctx.restore();
  }
  function redraw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    strokes.forEach(drawStroke);
  }
  function addStroke(s, skipSave) {
    if (!s || !s.id || seenIds[s.id]) return false;
    seenIds[s.id] = true;
    strokes.push(s);
    drawStroke(s);
    if (!skipSave) save();
    return true;
  }
  function removeStroke(id) {
    if (!seenIds[id]) return;
    delete seenIds[id];
    strokes = strokes.filter(function (s) { return s.id !== id; });
    save();
    redraw();
  }
  function clearBoard() {
    strokes = [];
    seenIds = {};
    save();
    redraw();
  }

  /* ---------- messaging ---------- */
  function send(msg) {
    // Always fan out to same-browser tabs.
    if (bc) { try { bc.postMessage(msg); } catch (e) {} }
    if (sbReady && sbChannel) {
      sbChannel.send({ type: 'broadcast', event: 'draw', payload: msg });
    } else if (sbChannel) {
      outbox.push(msg);
    }
  }
  function onMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'stroke') { addStroke(msg.stroke); }
    else if (msg.type === 'undo') { removeStroke(msg.id); }
    else if (msg.type === 'clear') { clearBoard(); }
    else if (msg.type === 'hello') {
      // A new client joined: offer the board we have.
      if (strokes.length) send({ type: 'state', strokes: strokes });
    }
    else if (msg.type === 'state') {
      // Adopt the room's board only if we have nothing yet.
      if (strokes.length === 0 && Array.isArray(msg.strokes) && msg.strokes.length) {
        msg.strokes.forEach(function (s) { addStroke(s, true); });
        save();
      }
    }
  }
  function setStatus(mode) {
    if (mode === 'live') {
      statusEl.textContent = '● Live';
      statusEl.className = 'status-pill live';
    } else if (mode === 'local') {
      statusEl.textContent = '● This device only';
      statusEl.className = 'status-pill offline';
    } else {
      statusEl.textContent = 'Connecting…';
      statusEl.className = 'status-pill';
    }
  }

  /* ---------- transports ---------- */
  try { bc = new BroadcastChannel('tv-draw-bc-' + ROOM); } catch (e) { bc = null; }
  if (bc) bc.onmessage = function (ev) { onMessage(ev.data); };

  function connectSupabase() {
    if (FORCE_LOCAL) { setStatus('local'); return; }
    if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) { setStatus('local'); return; }
    var script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
    script.onload = function () {
      try {
        sbClient = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
        });
        sbChannel = sbClient.channel(CHANNEL);
        sbChannel.on('broadcast', { event: 'draw' }, function (m) { onMessage(m.payload); });
        sbChannel.subscribe(function (status) {
          if (status === 'SUBSCRIBED') {
            sbReady = true;
            setStatus('live');
            while (outbox.length) {
              sbChannel.send({ type: 'broadcast', event: 'draw', payload: outbox.shift() });
            }
            send({ type: 'hello' });
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            sbReady = false;
            setStatus('local');
          }
        });
      } catch (e) { setStatus('local'); }
    };
    script.onerror = function () { setStatus('local'); };
    document.head.appendChild(script);
  }

  /* ---------- input ---------- */
  function pointOf(e) {
    var r = canvas.getBoundingClientRect();
    return [
      Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    ];
  }
  function uid() {
    return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  canvas.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    drawing = true;
    lastMid = null;
    current = { id: uid(), color: color, size: size, pts: [pointOf(e)] };
    if (tool === 'eraser') current.erase = true;
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!drawing || !current) return;
    e.preventDefault();
    current.pts.push(pointOf(e));
    drawLiveSegment(current.pts);
  });
  function endStroke() {
    if (!drawing || !current) return;
    drawing = false;
    if (current.pts.length >= 2) {
      addStroke(current);
      send({ type: 'stroke', stroke: current });
    }
    current = null;
    lastMid = null;
  }
  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);

  /* ---------- toolbar ---------- */
  function setTool(t) {
    tool = t;
    toolbar.querySelectorAll('.tool').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-tool') === t ? 'true' : 'false');
    });
  }
  toolbar.addEventListener('click', function (e) {
    var tl = e.target.closest('.tool');
    if (tl) { setTool(tl.getAttribute('data-tool')); return; }
    var sw = e.target.closest('.swatch');
    if (sw) {
      color = sw.getAttribute('data-color');
      setTool('pen');
      toolbar.querySelectorAll('.swatch').forEach(function (b) {
        b.setAttribute('aria-pressed', b === sw ? 'true' : 'false');
      });
      return;
    }
    var pill = e.target.closest('.pill[data-size]');
    if (pill) {
      size = parseInt(pill.getAttribute('data-size'), 10);
      toolbar.querySelectorAll('.pill[data-size]').forEach(function (b) {
        b.setAttribute('aria-pressed', b === pill ? 'true' : 'false');
      });
    }
  });
  var clearBtn = document.getElementById('clearBtn');
  var clearArmed = null;
  function disarmClear() {
    if (clearArmed) { clearTimeout(clearArmed); clearArmed = null; }
    clearBtn.textContent = 'Clear board';
    clearBtn.classList.remove('confirming');
  }
  clearBtn.addEventListener('click', function () {
    if (!clearArmed) {
      // First tap arms the confirm; second tap within 3s really clears.
      clearBtn.textContent = 'Tap again to clear';
      clearBtn.classList.add('confirming');
      clearArmed = setTimeout(disarmClear, 3000);
      return;
    }
    disarmClear();
    clearBoard();
    send({ type: 'clear' });
  });
  document.getElementById('undoBtn').addEventListener('click', function () {
    var last = strokes[strokes.length - 1];
    if (!last) return;
    removeStroke(last.id);
    send({ type: 'undo', id: last.id });
  });

  /* ---------- remote Back (physical remote, or the phone remote) ---------- */
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' || e.key === 'Backspace') {
      window.location.href = 'index.html';
    }
  });

  /* ---------- boot ---------- */
  load();
  fitCanvas();
  window.addEventListener('resize', fitCanvas);
  setStatus('connecting');
  connectSupabase();
  // Ask the room for its board shortly after boot (covers the case where
  // our own hello raced ahead of another client's subscribe).
  setTimeout(function () { send({ type: 'hello' }); }, 1200);

  // Test hook: lets Playwright inspect the board's strokes.
  window.__drawState = {
    count: function () { return strokes.length; },
    last: function () { return strokes[strokes.length - 1] || null; }
  };
})();
