/* What Should We Watch? — a rules-based picker, not an AI.
 * It filters data/watchlist.json by mood + length + who's watching, then
 * picks at random from the matches. If nothing matches, it relaxes the
 * length first, then falls back to mood-only matches and says so.
 * Remote / D-pad: the same spatial navigation as the Library, so the
 * physical remote — and the phone remote, whose keys arrive as synthetic
 * keydowns via remote-listener.js — move between pills and buttons.
 * Back/Escape returns home. */
(function () {
  'use strict';

  var FALLBACK = [
    { "title": "The Princess Bride", "year": 1987, "minutes": 98, "genres": ["Adventure", "Comedy"], "moods": ["funny", "feel-good", "cozy"], "who": ["couple", "family", "solo"] },
    { "title": "Home Alone", "year": 1990, "minutes": 103, "genres": ["Comedy", "Family"], "moods": ["funny", "feel-good"], "who": ["family", "couple"] },
    { "title": "Die Hard", "year": 1988, "minutes": 132, "genres": ["Action", "Thriller"], "moods": ["action", "thrilling"], "who": ["couple", "solo"] },
    { "title": "The Notebook", "year": 2004, "minutes": 123, "genres": ["Romance", "Drama"], "moods": ["cozy", "feel-good"], "who": ["couple"] },
    { "title": "Toy Story", "year": 1995, "minutes": 81, "genres": ["Animation", "Family"], "moods": ["funny", "feel-good"], "who": ["family", "couple"] },
    { "title": "Get Out", "year": 2017, "minutes": 104, "genres": ["Thriller", "Horror"], "moods": ["thrilling", "scary"], "who": ["couple", "solo"] }
  ];

  var titles = null;
  var sel = { mood: null, length: null, who: null };
  var lastPool = [];

  var resultEl = document.getElementById('result');
  var rLabel = document.getElementById('rLabel');
  var rTitle = document.getElementById('rTitle');
  var rMeta = document.getElementById('rMeta');
  var rWhy = document.getElementById('rWhy');
  var rAlts = document.getElementById('rAlts');
  var againBtn = document.getElementById('againBtn');
  var loadError = document.getElementById('loadError');

  function lengthBucket(min) {
    if (min < 90) return 'short';
    if (min <= 135) return 'medium';
    return 'long';
  }
  function matches(t, relaxLength) {
    if (sel.mood && t.moods.indexOf(sel.mood) === -1) return false;
    if (sel.who && t.who.indexOf(sel.who) === -1) return false;
    if (!relaxLength && sel.length && lengthBucket(t.minutes) !== sel.length) return false;
    return true;
  }
  function pickRandom(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  function show(pick, alts, note) {
    rLabel.textContent = note || "Tonight's pick";
    rTitle.textContent = pick.title;
    rMeta.textContent = pick.year + ' · ' + Math.floor(pick.minutes / 60) + 'h ' +
      (pick.minutes % 60) + 'm · ' + pick.genres.join(', ');
    var whys = [];
    if (sel.mood) whys.push('fits the ' + sel.mood + ' mood');
    if (sel.who === 'family') whys.push('good with the girls');
    if (sel.who === 'couple') whys.push('good for the two of you');
    rWhy.textContent = whys.length ? 'Why this one: ' + whys.join(', ') + '.' : '';
    rAlts.innerHTML = '';
    alts.forEach(function (a) {
      var b = document.createElement('button');
      b.className = 'alt';
      b.innerHTML = '<span class="a-title"></span><br><span class="a-meta"></span>';
      b.querySelector('.a-title').textContent = a.title;
      b.querySelector('.a-meta').textContent = a.year + ' · ' + a.minutes + ' min · ' + a.genres.join(', ');
      b.addEventListener('click', function () { show(a, lastPool.filter(function (x) { return x !== a; }).slice(0, 2), "Tonight's pick"); });
      rAlts.appendChild(b);
    });
    resultEl.hidden = false;
    againBtn.hidden = false;
  }

  function suggest() {
    if (!titles) return;
    var pool = titles.filter(function (t) { return matches(t, false); });
    var note = null;
    if (!pool.length) {
      pool = titles.filter(function (t) { return matches(t, true); });
      note = 'Nothing fit that length — closest by mood';
    }
    if (!pool.length) {
      pool = titles.filter(function (t) { return !sel.mood || t.moods.indexOf(sel.mood) === -1; });
      note = 'Nothing fit all three — by mood only';
    }
    if (!pool.length) { pool = titles.slice(); note = 'No filters matched — any of these'; }
    lastPool = pool;
    var pick = pickRandom(pool);
    var rest = pool.filter(function (x) { return x !== pick; });
    var alts = [];
    while (alts.length < 2 && rest.length) {
      alts.push(rest.splice(Math.floor(Math.random() * rest.length), 1)[0]);
    }
    show(pick, alts, note);
  }

  /* Single-select pills per group. */
  document.querySelectorAll('.pick-row').forEach(function (row) {
    row.addEventListener('click', function (e) {
      var pill = e.target.closest('.pill');
      if (!pill) return;
      var group = row.id.replace('Row', '');
      var value = pill.getAttribute('data-value');
      row.querySelectorAll('.pill').forEach(function (p) {
        p.setAttribute('aria-pressed', p === pill ? 'true' : 'false');
      });
      sel[group] = value;
    });
  });
  document.getElementById('suggestBtn').addEventListener('click', suggest);
  againBtn.addEventListener('click', suggest);

  /* ---------- Remote / D-pad: spatial navigation (same as the Library) ----------
     The physical remote moves focus on this page through the browser's
     native spatial navigation — but synthetic keydowns (from the phone
     remote via remote-listener.js) don't trigger that, so the page needs
     its own arrow handling for the remote to work here. */
  function focusables() {
    var all = Array.prototype.slice.call(document.querySelectorAll('#watchPage a, #watchPage button'));
    return all.filter(function (el) { return el.offsetParent !== null && !el.disabled && !el.hidden; });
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
    if (map[e.key]) { e.preventDefault(); moveFocus(map[e.key]); return; }
    if (e.key === 'Enter' || e.key === ' ') {
      var el = document.activeElement;
      if (el && el.classList && el.classList.contains('alt')) { e.preventDefault(); el.click(); }
      return;
    }
    if (e.key === 'Escape' || e.key === 'Backspace') {
      window.location.href = 'index.html';
    }
  });

  fetch('data/watchlist.json')
    .then(function (r) { if (!r.ok) throw new Error('list ' + r.status); return r.json(); })
    .then(function (d) {
      titles = Array.isArray(d.titles) ? d.titles : d;
      if (!titles || !titles.length) throw new Error('empty list');
    })
    .catch(function () {
      titles = FALLBACK;
      loadError.textContent = 'Could not load the full movie list, using a small built-in set instead.';
      loadError.hidden = false;
    });
})();
