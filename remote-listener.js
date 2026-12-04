/* Phone remote listener — TV side.
 * Listens on Supabase Realtime Broadcast channel "tv-remote:<room>" (and
 * BroadcastChannel for same-browser tabs) for keys sent from remote.html,
 * and applies them exactly as if pressed on the physical remote:
 *   - Arrow keys are re-dispatched as synthetic keydown events, so the
 *     page's own handler moves focus (and Hedwig hops along).
 *   - Enter clicks the focused link/button (synthetic keydowns don't fire
 *     default actions, so this is done explicitly); otherwise it is
 *     dispatched as a keydown for pages that handle Enter themselves.
 *   - Escape/Backspace are dispatched as keydowns (Library closes its
 *     detail, then goes home; the draw page goes home).
 *   - Home navigates to index.html.
 *   - {type:'open', app} focuses + clicks the matching [data-app] icon;
 *     if this page has no such icon it goes home first and opens it there
 *     (via sessionStorage, picked up on load below).
 * Included by index.html, library.html, watch.html and draw.html.
 * ?room=<name> picks a room (default: family).
 * ?transport=local forces the local-only path (used by the tests).
 */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var ROOM = (params.get('room') || 'family').replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'family';
  var FORCE_LOCAL = params.get('transport') === 'local';
  var CHANNEL = 'tv-remote:' + ROOM;
  var HOME_RE = /index\.html?$|\/$/;

  function isHome() { return HOME_RE.test(location.pathname); }

  function keyEvent(key) {
    var ev;
    try {
      ev = new KeyboardEvent('keydown', { key: key, bubbles: true, cancelable: true });
    } catch (e) {
      ev = document.createEvent('Event');
      ev.initEvent('keydown', true, true);
      ev.key = key;
    }
    document.dispatchEvent(ev);
  }

  function clickFocused() {
    var el = document.activeElement;
    if (el && (el.tagName === 'A' || el.tagName === 'BUTTON')) { el.click(); return true; }
    return false;
  }

  function openApp(app) {
    var name = String(app || '').toLowerCase();
    var el = null;
    Array.prototype.slice.call(document.querySelectorAll('[data-app]')).forEach(function (n) {
      if (String(n.getAttribute('data-app') || '').toLowerCase() === name) el = n;
    });
    if (el) { el.focus(); el.click(); return; }
    // No such icon on this page: go home and open it there.
    try { sessionStorage.setItem('tvhome.pendingOpen', String(app)); } catch (e) {}
    if (!isHome()) window.location.href = 'index.html';
  }

  function onMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'key') {
      var k = msg.key;
      if (k === 'Enter') { if (!clickFocused()) keyEvent('Enter'); }
      else if (k === 'Home') { if (!isHome()) window.location.href = 'index.html'; }
      else if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown' ||
               k === 'Escape' || k === 'Backspace') { keyEvent(k); }
    } else if (msg.type === 'open') {
      openApp(msg.app);
    }
  }

  // Quick-jump requested from another page: open it once this page loads.
  // (app.js focuses the first icon on load; this runs after, so the click
  // below wins.)
  try {
    var pending = sessionStorage.getItem('tvhome.pendingOpen');
    if (pending) {
      sessionStorage.removeItem('tvhome.pendingOpen');
      window.addEventListener('load', function () { openApp(pending); });
    }
  } catch (e) {}

  var bc = null;
  try { bc = new BroadcastChannel('tv-remote-bc-' + ROOM); } catch (e) { bc = null; }
  if (bc) bc.onmessage = function (ev) { onMessage(ev.data); };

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
        var ch = client.channel(CHANNEL);
        ch.on('broadcast', { event: 'remote' }, function (m) { onMessage(m.payload); });
        ch.subscribe(function () {});
      } catch (e) {}
    };
    document.head.appendChild(script);
  }
  connectSupabase();

  // Test hook: lets Playwright drive the handler directly.
  window.__remoteListener = { onMessage: onMessage };
})();
