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
  /* ---------- Hedwig: the photographic owl hops to perch on the focused
     icon, leaving a fading ghost behind; the backdrop gently zooms toward
     the icon row as she moves. The owl divs are direct children of <body>
     positioned against the viewport, so placeOwl uses viewport coords. */
  var owl = document.getElementById('hedwig');
  var ghost = document.getElementById('hedwig-ghost');
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var zoomTimer = null;
  /* Owl photo is 320x466 (cropped tight: talons at the bottom edge).
     Displayed 78px wide she is ~114px tall. She perches ON the focused
     icon: her feet land on the top edge of the icon's visible glyph, so
     placeOwl measures the SVG's own bounding box (getBBox) — the glyphs
     sit at different heights inside their viewBoxes (the Prime smile, for
     instance, starts halfway down its box), which is what left her floating
     when the perch was measured from the anchor's top edge instead. */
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
    var w = owl.offsetWidth || 78;
    var h = owl.offsetHeight || 114;
    var top = glyphTop(el);
    if (top === null || !isFinite(top)) top = r.top; /* fallback: anchor top */
    var newLeft = r.left + r.width / 2 - w / 2;
    /* Feet (image bottom edge) sit 4px inside the glyph's top edge. */
    var newTop = top - h + 4;
    if (hop && !reducedMotion && owl.classList.contains('on')) {
      /* Ghost: a translucent copy left behind at the old perch, offset
         up-left, fading out — the motion trail from the reel. */
      if (ghost) {
        var oldLeft = parseFloat(owl.style.left) || newLeft;
        var oldTop = parseFloat(owl.style.top) || newTop;
        ghost.style.left = (oldLeft - 18) + 'px';
        ghost.style.top = (oldTop - 14) + 'px';
        ghost.style.transition = 'none';
        ghost.style.opacity = '0.28';
        void ghost.offsetWidth; /* reflow so the fade-out below animates */
        ghost.style.transition = 'opacity .7s ease';
        ghost.style.opacity = '0';
      }
      owl.classList.remove('hop');
      void owl.offsetWidth; /* restart the hop animation */
      owl.classList.add('hop');
    }
    owl.style.left = newLeft + 'px';
    owl.style.top = newTop + 'px';
    owl.classList.add('on');
    /* Gentle zoom toward the icon row, easing back out after a beat. */
    if (!reducedMotion) {
      document.body.classList.add('zooming');
      if (zoomTimer) clearTimeout(zoomTimer);
      zoomTimer = setTimeout(function () { document.body.classList.remove('zooming'); }, 1500);
    }
  }
  grid.addEventListener('focusin', function (e) {
    if (e.target && e.target.classList.contains('icon')) placeOwl(e.target, true);
  });
  window.addEventListener('resize', function () {
    var cur = document.activeElement;
    if (cur && cur.classList && cur.classList.contains('icon')) placeOwl(cur, false);
  });
  /* Start with the first tile focused so the remote works immediately. */
  window.addEventListener('load', function () {
    var items = focusables();
    if (items.length) { items[0].focus(); placeOwl(items[0], false); }
  });
})();
