/* TV Home — clock, weather, remote-friendly focus. No tracking, no ads. */
(function () {
  'use strict';

  /* ---------- Clock & date (America/New_York) ---------- */
  var clockEl = document.getElementById('clock');
  var dateEl = document.getElementById('date');
  function tickClock() {
    var now = new Date();
    clockEl.textContent = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/New_York'
    }).format(now);
    dateEl.textContent = new Intl.DateTimeFormat('en-US', {
      weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/New_York'
    }).format(now);
  }
  tickClock();
  setInterval(tickClock, 1000);

  /* ---------- Weather — Open-Meteo, no API key ---------- */
  var WX = {
    0: ['☀', 'Clear'], 1: ['🌤', 'Mostly clear'], 2: ['⛅', 'Partly cloudy'], 3: ['☁', 'Cloudy'],
    45: ['🌫', 'Foggy'], 48: ['🌫', 'Foggy'],
    51: ['🌦', 'Light drizzle'], 53: ['🌦', 'Drizzle'], 55: ['🌦', 'Drizzle'],
    61: ['🌧', 'Light rain'], 63: ['🌧', 'Rain'], 65: ['🌧', 'Heavy rain'],
    66: ['🌧', 'Freezing rain'], 67: ['🌧', 'Freezing rain'],
    71: ['🌨', 'Light snow'], 73: ['🌨', 'Snow'], 75: ['❄', 'Heavy snow'],
    80: ['🌦', 'Rain showers'], 81: ['🌦', 'Rain showers'], 82: ['🌧', 'Heavy showers'],
    95: ['⛈', 'Thunderstorm']
  };
  var wxGlyph = document.getElementById('wxGlyph');
  var wxTemp = document.getElementById('wxTemp');
  var wxSub = document.getElementById('wxSub');
  var wxDays = document.getElementById('wxDays');
  function loadWeather() {
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=41.1408&longitude=-73.2606' +
      '&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,weather_code' +
      '&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=America%2FNew_York&forecast_days=4';
    fetch(url).then(function (r) { if (!r.ok) throw new Error('wx ' + r.status); return r.json(); })
      .then(function (d) {
        var cur = d.current || {};
        var code = WX[cur.weather_code] || ['☁', ''];
        wxGlyph.textContent = code[0];
        wxTemp.textContent = Math.round(cur.temperature_2m) + '°';
        var today = d.daily || {};
        var hi = today.temperature_2m_max ? Math.round(today.temperature_2m_max[0]) : null;
        var lo = today.temperature_2m_min ? Math.round(today.temperature_2m_min[0]) : null;
        wxSub.textContent = 'Fairfield, CT · ' + code[1] + (hi !== null ? ' · H ' + hi + '° / L ' + lo + '°' : '');
        wxDays.innerHTML = '';
        var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        for (var i = 1; i < Math.min(4, (today.time || []).length); i++) {
          var dt = new Date(today.time[i] + 'T12:00:00');
          var dc = WX[today.weather_code[i]] || ['☁', ''];
          var span = document.createElement('span');
          span.innerHTML = days[dt.getDay()] + ' ' + dc[0] + ' <b>' +
            Math.round(today.temperature_2m_max[i]) + '° / ' + Math.round(today.temperature_2m_min[i]) + '°</b>';
          wxDays.appendChild(span);
        }
      })
      .catch(function () {
        wxGlyph.textContent = '☁';
        wxTemp.textContent = '--°';
        wxSub.textContent = 'Fairfield, CT · weather unavailable';
      });
  }
  loadWeather();
  setInterval(loadWeather, 15 * 60 * 1000);

  /* ---------- Remote / D-pad navigation ---------- */
  var grid = document.getElementById('grid');
  function focusables() {
    return Array.prototype.slice.call(grid.querySelectorAll('.icon'));
  }
  function rectOf(el) { return el.getBoundingClientRect(); }
  function moveFocus(dir) {
    var items = focusables();
    var cur = document.activeElement;
    if (!cur || items.indexOf(cur) === -1) { items[0].focus(); return; }
    var r = rectOf(cur), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var best = null, bestScore = Infinity;
    items.forEach(function (el) {
      if (el === cur) return;
      var q = rectOf(el), qx = q.left + q.width / 2, qy = q.top + q.height / 2;
      var dx = qx - cx, dy = qy - cy;
      var primary, secondary;
      if (dir === 'left') { if (dx >= -4) return; primary = -dx; secondary = Math.abs(dy); }
      if (dir === 'right') { if (dx <= 4) return; primary = dx; secondary = Math.abs(dy); }
      if (dir === 'up') { if (dy >= -4) return; primary = -dy; secondary = Math.abs(dx); }
      if (dir === 'down') { if (dy <= 4) return; primary = dy; secondary = Math.abs(dx); }
      var score = primary * 3 + secondary;
      if (score < bestScore) { bestScore = score; best = el; }
    });
    if (best) best.focus();
  }
  document.addEventListener('keydown', function (e) {
    var map = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    if (map[e.key]) { e.preventDefault(); moveFocus(map[e.key]); }
  });
  /* ---------- Hedwig: the creator's real animated snowy owl ----------
     Sprite sheets from the Castle Home assets (owl.js frame data).
     She idles (12 fps loop: head turns, blinks) while focus rests, and
     on a focus move she does a jump-cut hop: three key frames (leave,
     wings spread, land) over ~130ms, and the div snaps to the new icon
     instantly — no slide, no 85-frame flight. The full hop was driven by
     a 24fps interval and took seconds on the weak Fire Stick WebView;
     the cut is timer-light and lands in ~130ms even there.
     The canvas is a direct child of <body>, positioned against the
     viewport, so placeOwl uses viewport coords. */
  var owl = document.getElementById('hedwig');
  var owlCanvas = document.getElementById('owl-canvas');
  var octx = owlCanvas ? owlCanvas.getContext('2d') : null;
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /* Canvas is 148x114: the idle sheet draws 78px wide, the hop sheet
     124px wide, both 114px tall, feet anchored at the same canvas point
     (62, 112) via each sheet's footX/footY — so both animations perch
     on the same spot. The canvas is wider than the hop cell's drawn
     width on purpose: in flight the owl's wings spread to the cell's
     right edge, and a 124px canvas clipped the wingtip. */
  var OWL = window.OWL_SHEETS || null;
  var CANVAS_W = 148, DISPLAY_H = 114, FOOT_X = 62, FOOT_Y = 112;
  /* Jump-cut hop: key frames [leave, wings spread] then land (~130ms). */
  var HOP_CUT = [10, 45];
  var hopTimer = null;
  var owlImgs = {}, owlMode = 'idle', owlFrame = 0, owlTickN = 0, owlTimer = null;
  function owlScale(sheet) { return DISPLAY_H / sheet.ch; }
  function drawOwlFrame(name, frame) {
    if (!OWL || !octx) return false;
    var sheet = OWL[name], img = owlImgs[name];
    if (!sheet || !img || !img.complete || !img.naturalWidth) return false;
    var s = owlScale(sheet);
    var sx = (frame % sheet.cols) * sheet.cw;
    var sy = Math.floor(frame / sheet.cols) * sheet.ch;
    var dx = FOOT_X - sheet.footX * s;
    var dy = FOOT_Y - sheet.footY * s;
    octx.clearRect(0, 0, CANVAS_W, DISPLAY_H);
    octx.drawImage(img, sx, sy, sheet.cw, sheet.ch, dx, dy, sheet.cw * s, sheet.ch * s);
    return true;
  }
  function owlShowIdle() {
    owlMode = 'idle'; owlFrame = 0;
    if (owlCanvas) owlCanvas.style.transform = ''; /* un-mirror after a hop */
    drawOwlFrame('idle', 0);
  }
  function owlTick() {
    if (!OWL || owlMode === 'hop') return; /* hop is timer-driven; never clobber its frames */
    owlTickN++;
    if (owlTickN % 2 === 0) {
      /* Idle runs at 12 fps: one frame every other 24fps tick. */
      owlFrame = (owlFrame + 1) % OWL.idle.n;
      drawOwlFrame('idle', owlFrame);
    }
  }
  function owlPlayHop(movingLeft) {
    if (!OWL || reducedMotion) return;
    owlMode = 'hop';
    /* Flip the leap so it arcs toward the new icon when moving left.
       Mirror around the feet point (scaled to the laid-out canvas size)
       so the perch point doesn't move. */
    if (owlCanvas) {
      var ox = FOOT_X * (owlCanvas.offsetWidth / CANVAS_W);
      var oy = FOOT_Y * (owlCanvas.offsetHeight / DISPLAY_H);
      owlCanvas.style.transformOrigin = ox + 'px ' + oy + 'px';
      owlCanvas.style.transform = movingLeft ? 'scaleX(-1)' : '';
    }
    /* Jump-cut: leave frame, wings-spread frame, then land — ~130ms.
       Two short timers, no interval, so a slow device can't stretch it. */
    if (hopTimer) clearTimeout(hopTimer);
    drawOwlFrame('hop', HOP_CUT[0]);
    hopTimer = setTimeout(function () {
      drawOwlFrame('hop', HOP_CUT[1]);
      hopTimer = setTimeout(function () { owlShowIdle(); }, 65);
    }, 65);
  }
  function owlStart() {
    if (!OWL) return;
    if (reducedMotion) { owlShowIdle(); return; }
    if (owlTimer) return;
    owlTimer = setInterval(owlTick, 1000 / 24);
  }
  /* Test hook: lets Playwright measure hop duration precisely. */
  window.__owlState = {
    mode: function () { return owlMode; },
    frame: function () { return owlFrame; }
  };
  /* Preload both sheets immediately (scripts run at the end of <body>,
     so the DOM is parsed) — not on window load, so the owl appears as
     soon as the sheets arrive instead of waiting for every asset. A
     failed sheet retries once, so a slow/flaky connection doesn't leave
     her invisible. */
  (function owlPreload() {
    if (!OWL) return;
    ['idle', 'hop'].forEach(function (name) {
      var img = new Image();
      var retried = false;
      img.onload = function () {
        if (name === 'idle') { owlStart(); owlShowIdle(); }
      };
      img.onerror = function () {
        if (!retried) {
          retried = true;
          setTimeout(function () { img.src = OWL[name].src; }, 600);
        }
      };
      img.src = OWL[name].src;
      owlImgs[name] = img;
    });
  })();
  /* Owl perches ON the focused icon: her feet land on the top edge of the
     icon's visible glyph, so placeOwl measures the SVG's own bounding box
     (getBBox) — the glyphs sit at different heights inside their viewBoxes
     (the Prime smile, for instance, starts halfway down its box), which is
     what left her floating when the perch was measured from the anchor's
     top edge instead. */
  function glyphTop(el) {
    try {
      var svg = el.querySelector('svg');
      if (!svg) return null;
      var sr = svg.getBoundingClientRect();
      var bb = svg.getBBox();
      var vb = svg.viewBox && svg.viewBox.baseVal ? svg.viewBox.baseVal : { x: 0, y: 0, width: 100, height: 100 };
      var scaleY = sr.height / (vb.height || 100);
      return sr.top + (bb.y - (vb.y || 0)) * scaleY;
    } catch (e) { return null; }
  }
  function placeOwl(el, hop) {
    if (!owl || !el) return;
    var r = el.getBoundingClientRect();
    /* Position by the FEET point (FOOT_X, FOOT_Y in canvas coords, scaled
       to the laid-out size), not by the div's center — the canvas is wider
       than the idle owl, so centering the div would perch her off-center. */
    var w = owl.offsetWidth || CANVAS_W;
    var h = owl.offsetHeight || DISPLAY_H;
    var fx = FOOT_X * (w / CANVAS_W);
    var fy = FOOT_Y * (h / DISPLAY_H);
    var top = glyphTop(el);
    if (top === null || !isFinite(top)) top = r.top; /* fallback: anchor top */
    var newLeft = r.left + r.width / 2 - fx;
    /* Feet sit 4px inside the glyph's top edge. */
    var newTop = top - fy + 4;
    /* Move first (no slide transition — the div snaps instantly), then
       play the jump-cut hop at the new perch. The hop only plays when
       she was already perched; the first placement just lands her. */
    var wasOn = owl.classList.contains('on');
    var movingLeft = false;
    if (hop && !reducedMotion && wasOn) {
      var oldLeft = parseFloat(owl.style.left);
      movingLeft = isFinite(oldLeft) && newLeft < oldLeft;
    }
    owl.style.left = newLeft + 'px';
    owl.style.top = newTop + 'px';
    owl.classList.add('on');
    if (hop && !reducedMotion && wasOn) owlPlayHop(movingLeft);
  }
  grid.addEventListener('focusin', function (e) {
    if (e.target && e.target.classList.contains('icon')) placeOwl(e.target, true);
  });
  window.addEventListener('resize', function () {
    var cur = document.activeElement;
    if (cur && cur.classList && cur.classList.contains('icon')) placeOwl(cur, false);
  });
  /* Start with the first tile focused so the remote works immediately.
     Place her as soon as the script runs (DOM is parsed — scripts sit
     at the end of <body>), not only on window load, so she's perched
     even while big assets are still arriving; the load handler
     re-places her once everything has settled. */
  (function owlPlaceNow() {
    var items = focusables();
    if (items.length) { items[0].focus(); placeOwl(items[0], false); }
  })();
  window.addEventListener('load', function () {
    var items = focusables();
    if (items.length) { items[0].focus(); placeOwl(items[0], false); }
  });
})();
