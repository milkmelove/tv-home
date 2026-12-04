/* TV Remote — phone side.
 * Sends keys + quick-jump opens to the TV over Supabase Realtime
 * Broadcast ("tv-remote:<room>") and BroadcastChannel (same-browser tabs,
 * used by the automated tests). The TV side (remote-listener.js, included
 * by every TV page) applies them as if pressed on the physical remote.
 * ?room=<name> picks a room (default: family).
 * ?transport=local forces the local-only path (used by the tests).
 */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var ROOM = (params.get('room') || 'family').replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'family';
  var FORCE_LOCAL = params.get('transport') === 'local';
  var CHANNEL = 'tv-remote:' + ROOM;

  var statusEl = document.getElementById('remoteStatus');
  var sbChannel = null, sbReady = false;
  var bc = null; // BroadcastChannel (same-browser tabs + offline fallback)
  var outbox = []; // messages waiting for the Supabase channel to subscribe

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

  function send(msg) {
    if (bc) { try { bc.postMessage(msg); } catch (e) {} }
    if (sbReady && sbChannel) {
      sbChannel.send({ type: 'broadcast', event: 'remote', payload: msg });
    } else if (sbChannel) {
      outbox.push(msg);
    }
  }

  function flash(el) {
    el.classList.add('pressed');
    setTimeout(function () { el.classList.remove('pressed'); }, 160);
  }

  /* One delegated handler for every remote button: data-key sends a key,
   * data-app sends a quick-jump open. */
  document.addEventListener('click', function (e) {
    var kb = e.target.closest('[data-key]');
    if (kb) { send({ type: 'key', key: kb.getAttribute('data-key') }); flash(kb); return; }
    var ap = e.target.closest('[data-app]');
    if (ap) { send({ type: 'open', app: ap.getAttribute('data-app') }); flash(ap); }
  });

  /* ---------- transports ---------- */
  try { bc = new BroadcastChannel('tv-remote-bc-' + ROOM); } catch (e) { bc = null; }

  function connectSupabase() {
    if (FORCE_LOCAL) { setStatus('local'); return; }
    if (!window.SUPABASE_URL || !window.SUPABASE_ANON_KEY) { setStatus('local'); return; }
    var script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
    script.onload = function () {
      try {
        var client = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
        });
        sbChannel = client.channel(CHANNEL);
        sbChannel.subscribe(function (status) {
          if (status === 'SUBSCRIBED') {
            sbReady = true;
            setStatus('live');
            while (outbox.length) {
              sbChannel.send({ type: 'broadcast', event: 'remote', payload: outbox.shift() });
            }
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

  setStatus('connecting');
  connectSupabase();

  // Test hook: lets Playwright send keys without tapping.
  window.__remote = { send: send };
})();
