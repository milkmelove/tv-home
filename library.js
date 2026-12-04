/* The Library — eight Harry Potter books on the shelf. Pick one to open
 * it: see the film, watch it on Stremio, or pick it for tonight. Remote /
 * D-pad navigation throughout; Back closes the detail, then goes home. */
(function () {
  'use strict';

  var FILMS = [
    { title: "Harry Potter and the Philosopher's Stone", year: 2001, min: 152,
      line: "A boy who lived under the stairs discovers he's a wizard — and that a stone can grant eternal life." },
    { title: 'Harry Potter and the Chamber of Secrets', year: 2002, min: 161,
      line: 'Something is petrifying students at Hogwarts, and the Chamber of Secrets has been opened.' },
    { title: 'Harry Potter and the Prisoner of Azkaban', year: 2004, min: 142,
      line: 'An escaped prisoner is after Harry, a werewolf roams the grounds, and time itself bends.' },
    { title: 'Harry Potter and the Goblet of Fire', year: 2005, min: 157,
      line: "Harry's name comes out of the Goblet of Fire — and the Triwizard Tournament turns deadly." },
    { title: 'Harry Potter and the Order of the Phoenix', year: 2007, min: 138,
      line: 'With Voldemort back and the Ministry in denial, Harry teaches his friends to fight.' },
    { title: 'Harry Potter and the Half-Blood Prince', year: 2009, min: 153,
      line: "Dumbledore shows Harry the Dark Lord's past, while a prince's old potions book changes everything." },
    { title: 'Harry Potter and the Deathly Hallows – Part 1', year: 2010, min: 146,
      line: 'On the run with no school and no plan, Harry, Ron and Hermione hunt the Horcruxes.' },
    { title: 'Harry Potter and the Deathly Hallows – Part 2', year: 2011, min: 130,
      line: 'It all ends at Hogwarts — the final battle for the wizarding world.' }
  ];

  var booksEl = document.getElementById('books');
  var labelEl = document.getElementById('bookLabel');
  var detailEl = document.getElementById('filmDetail');
  var filmTitle = document.getElementById('filmTitle');
  var filmMeta = document.getElementById('filmMeta');
  var filmLine = document.getElementById('filmLine');
  var watchBtn = document.getElementById('watchBtn');
  var pickBtn = document.getElementById('pickBtn');
  var closeBtn = document.getElementById('closeBtn');
  var current = 0;

  function runtime(min) { return Math.floor(min / 60) + 'h ' + (min % 60) + 'm'; }
  function showLabel(i) {
    var f = FILMS[i];
    labelEl.textContent = f.title + ' · ' + f.year;
  }
  function openDetail(i) {
    current = i;
    var f = FILMS[i];
    filmTitle.textContent = f.title;
    filmMeta.textContent = f.year + ' · ' + runtime(f.min) + ' · Fantasy';
    filmLine.textContent = f.line;
    detailEl.hidden = false;
    document.body.classList.add('detail-open');
    watchBtn.focus();
  }
  function closeDetail(refocusBook) {
    detailEl.hidden = true;
    document.body.classList.remove('detail-open');
    if (refocusBook) {
      var b = booksEl.querySelector('[data-index="' + current + '"]');
      if (b) b.focus();
    }
  }
  function detailOpen() { return !detailEl.hidden; }

  booksEl.addEventListener('click', function (e) {
    var book = e.target.closest('.book');
    if (book) openDetail(parseInt(book.getAttribute('data-index'), 10));
  });
  booksEl.addEventListener('focusin', function (e) {
    var book = e.target.closest('.book');
    if (book) { current = parseInt(book.getAttribute('data-index'), 10); showLabel(current); }
  });
  closeBtn.addEventListener('click', function () { closeDetail(true); });
  pickBtn.addEventListener('click', function () {
    try { localStorage.setItem('tvhome.pick', JSON.stringify({ title: FILMS[current].title, year: FILMS[current].year })); } catch (e) {}
    window.location.href = 'index.html';
  });

  /* ---------- Remote / D-pad: spatial navigation ---------- */
  function focusables() {
    var all = Array.prototype.slice.call(document.querySelectorAll('#libPage a, #libPage button'));
    return all.filter(function (el) { return el.offsetParent !== null && !el.disabled; });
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
    if (e.key === 'Escape' || e.key === 'Backspace') {
      if (detailOpen()) { e.preventDefault(); closeDetail(true); }
      else { window.location.href = 'index.html'; }
    }
  });

  /* Start with the first book focused so the remote works immediately. */
  window.addEventListener('load', function () {
    var first = booksEl.querySelector('[data-index="0"]');
    if (first) { first.focus(); showLabel(0); }
  });
})();
