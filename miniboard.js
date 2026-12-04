/* Live board preview on the home screen.
 * Renders the shared drawing board's strokes, scaled down, inside the
 * framed panel on index.html. Reads the localStorage-persisted strokes on
 * load (same origin/key as draw.html, so the drawing is there even before
 * any new stroke) and subscribes to the same Supabase Broadcast channel
 * "tv-draw:family" so new strokes appear live, plus BroadcastChannel and
 * storage events for same-device updates.
 * Render-only: it never writes strokes to localStorage. The panel is a
 * plain link — it is NOT part of the D-pad spatial navigation (app.js only
 * moves among #grid .icon), so the remote stays clean; tap/click (or Tab
 * + Enter) opens the full board.
 * ?transport=local forces the local-only path (used by the tests).
 */
(function () {
  'use strict';

  var canvas = document.getElementById('miniBoard');
  if (!canvas) return;
  var emptyEl = document.getElementById('miniBoardEmpty');
  var liveEl = document.getElementById('miniBoardLive');
  var params = new URLSearchParams(location.search);
  var ROOM = 'family';
  var FORCE_LOCAL = params.get('transport') === 'local';
  var LS_KEY = 'tvhome-draw-' + ROOM;
  var CHANNEL = 'tv-draw:' + ROOM;

  var ctx = canvas.getContext('2d');
  var strokes = [];
  var seenIds = {};
  var sbChannel = null, sbReady = false;
  var bc = null;
  var outbox = [];

  /* ---------- rendering (same quadratic smoothing as draw.js) ---------- */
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
    ctx.save();
    if (s.erase) ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = s.erase ? 'rgba(0,0,0,1)' : s.color;
    ctx.lineWidth = Math.max(1, s.size * (window.devicePixelRatio || 1));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    var pts = s.pts;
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
  function redraw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    strokes.forEach(drawStroke);
    if (emptyEl) emptyEl.hidden = strokes.length > 0;
  }
  function addStroke(s) {
    if (!s || !s.id || seenIds[s.id]) return false;
    seenIds[s.id] = true;
    strokes.push(s);
    drawStroke(s);
    if (emptyEl) emptyEl.hidden = true;
    return true;
  }
  function removeStroke(id) {
    if (!seenIds[id]) return;
    delete seenIds[id];
    strokes = strokes.filter(function (s) { return s.id !== id; });
    redraw();
  }
  function clearBoard() {
    strokes = [];
    seenIds = {};
    redraw();
  }
  function load() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr)) arr.forEach(function (s) { addStroke(s); });
      }
    } catch (e) {}
    redraw();
  }

  /* ---------- messaging (same shapes as draw.js) ---------- */
  function send(msg) {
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
      if (strokes.length) send({ type: 'state', strokes: strokes });
    }
    else if (msg.type === 'state') {
      if (strokes.length === 0 && Array.isArray(msg.strokes) && msg.strokes.length) {
        msg.strokes.forEach(function (s) { addStroke(s); });
        redraw();
      }
    }
  }
  function setLive(on) { if (liveEl) liveEl.hidden = !on; }

  /* ---------- transports ---------- */
  try { bc = new BroadcastChannel('tv-draw-bc-' + ROOM); } catch (e) { bc = null; }
  if (bc) bc.onmessage = function (ev) { onMessage(ev.data); };
  // Same-device updates (e.g. the board page saved while this page is open
  // in another tab): localStorage writes fire a storage event.
  window.addEventListener('storage', function (e) {
    if (e.key === LS_KEY) { strokes = []; seenIds = {}; load(); }
  });

  function connectSupabase() {
    if (FORCE_LOCAL) return;
    if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) return;
    var script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
    script.onload = function () {
      try {
        var client = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
        });
        sbChannel = client.channel(CHANNEL);
        sbChannel.on('broadcast', { event: 'draw' }, function (m) { onMessage(m.payload); });
        sbChannel.subscribe(function (status) {
          if (status === 'SUBSCRIBED') {
            sbReady = true;
            setLive(true);
            while (outbox.length) {
              sbChannel.send({ type: 'broadcast', event: 'draw', payload: outbox.shift() });
            }
            send({ type: 'hello' });
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            sbReady = false;
            setLive(false);
          }
        });
      } catch (e) {}
    };
    document.head.appendChild(script);
  }

  load();
  fitCanvas();
  window.addEventListener('resize', fitCanvas);
  connectSupabase();
  setTimeout(function () { send({ type: 'hello' }); }, 1200);

  // Test hook: lets Playwright check the preview's stroke count.
  window.__miniBoard = {
    count: function () { return strokes.length; },
    redraw: redraw
  };
})();
