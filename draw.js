/* Drawing Board — shared canvas for the house.
 *
 * Sync: Supabase Realtime Broadcast on channel "tv-draw:<room>" (no table
 * needed — broadcast is ephemeral pub/sub). Every client also keeps the
 * strokes in localStorage, so the board survives a reload, and a client
 * that just joined asks the room for the current board ("hello" -> "state").
 * Same-browser tabs additionally sync over BroadcastChannel, which also
 * serves as the offline fallback when Supabase can't be reached.
 * ?transport=local forces the local-only path (used by the automated tests).
 * ?kiosk=1 hides the toolbar (TV display mode).
 * ?room=<name> picks a different shared board (default: family).
 */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var ROOM = (params.get('room') || 'family').replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'family';
  var KIOSK = params.get('kiosk') === '1';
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
  var drawing = false;
  var current = null;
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

  /* ---------- rendering ---------- */
  function fitCanvas() {
    var r = canvas.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    redraw();
  }
  function drawStroke(s) {
    if (!s.pts || s.pts.length < 2) return;
    var w = canvas.width, h = canvas.height;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = Math.max(1, s.size * (window.devicePixelRatio || 1));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(s.pts[0][0] * w, s.pts[0][1] * h);
    for (var i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i][0] * w, s.pts[i][1] * h);
    ctx.stroke();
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
    current = { id: uid(), color: color, size: size, pts: [pointOf(e)] };
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!drawing || !current) return;
    e.preventDefault();
    current.pts.push(pointOf(e));
    drawStroke({ id: current.id, color: current.color, size: current.size, pts: current.pts.slice(-2) });
  });
  function endStroke() {
    if (!drawing || !current) return;
    drawing = false;
    if (current.pts.length >= 2) {
      addStroke(current);
      send({ type: 'stroke', stroke: current });
    }
    current = null;
  }
  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);

  /* ---------- toolbar ---------- */
  toolbar.addEventListener('click', function (e) {
    var sw = e.target.closest('.swatch');
    if (sw) {
      color = sw.getAttribute('data-color');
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
  document.getElementById('clearBtn').addEventListener('click', function () {
    clearBoard();
    send({ type: 'clear' });
  });
  document.getElementById('undoBtn').addEventListener('click', function () {
    var last = strokes[strokes.length - 1];
    if (!last) return;
    removeStroke(last.id);
    send({ type: 'undo', id: last.id });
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
})();
