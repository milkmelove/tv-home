# TV Home

A custom, ad-free home screen for the Fire TV Stick on the Vizio TV. No laptop
connected to the TV — the stick is the only thing plugged in. The Windows laptop
stays on as the media server (Sonarr / Radarr / Jellyfin at `192.168.1.42`) and
the stick talks to it over wifi.

- **Home** (`index.html`) — big clock and date, weather for Fairfield, CT
  (Open-Meteo, no key), and a bare row of candle-gold icon silhouettes for
  Stremio, Jellyfin, YouTube, Prime Video and Netflix, plus the Drawing Board,
  the movie picker and the Library. Hogwarts night theme: castle over the
  lake, flickering windows, drifting mist and stars, and a photographic
  Hedwig who hops between icons as you move the remote. Remote-friendly:
  arrow keys move, OK opens.
- **The Library** (`library.html`) — the eight Harry Potter films as
  leather-bound books on a wooden shelf (candles, hourglass, globe, potion
  bottles). Browse with the arrows, open a book to see the film, watch it
  on Stremio, or pick it for tonight.
- **Drawing Board** (`draw.html`) — one shared canvas. Open the same page on
  a phone and draw; strokes show up on the TV live. Pen (6 colors incl.
  gold) and eraser, three brush sizes, undo, two-tap clear, smooth strokes.
  Sync runs on Supabase Realtime Broadcast (same project the other apps
  use) with a same-browser fallback, and the board is saved on each device.
  The home screen shows a live mini-board preview of the shared drawing.
- **Phone Remote** (`remote.html`) — open it on a phone to control the TV:
  D-pad, OK, Back, Home, and quick-jump buttons for all eight apps. It talks
  to the TV over the same live channel as the drawing board.
- **What Should We Watch?** (`watch.html`) — pick a mood, a length and who's
  watching; the picker filters `data/watchlist.json` and picks at random.
  It is a rules-based picker, not an AI.

No build step, no tracking, no ads. Static HTML/CSS/JS, deployed on
Cloudflare Pages (push to `main` deploys).

## Open it on the Fire Stick

1. On the Fire Stick, open the **Silk** browser (Internet app).
2. Go to the live URL: **https://tv-home-cab.pages.dev/** (fill in once the Pages
   project exists — see *Deploy* below).
3. In Silk: menu (⋮) → **Bookmarks** → **Add Bookmark**, then long-press the
   bookmark → **Add to Favorites** so it sits on Silk's home page.
4. Every time you want the home screen, open Silk and tap the bookmark.
   Silk has no custom home page setting, so the bookmark is the way in.

## App tiles — how they launch

Tiles use Android intent URLs. Tapping one hands off to Fire OS, which opens
the app. If the app is not installed, Fire OS opens the fallback web page
instead (`S.browser_fallback_url`).

| Tile | Package | Intent opens | If the app is not installed |
| --- | --- | --- | --- |
| Stremio | `com.stremio.one` | Stremio app | Opens https://web.stremio.com/ in Silk (playable in the browser) |
| Jellyfin | `org.jellyfin.androidtv` | Jellyfin for Fire TV app | Opens http://192.168.1.42:8096/ in Silk — the Jellyfin web UI |
| YouTube | `com.google.android.youtube.tv` | YouTube app | Opens https://www.youtube.com/tv in Silk |
| Prime Video | `com.amazon.amazonvideo.livingroom` | Prime Video app | Opens https://app.primevideo.com/ in Silk |
| Netflix | `com.netflix.ninja` | Netflix app | Opens https://www.netflix.com/ in Silk |

Intent URLs cannot be tested from a laptop — they only work on the Fire Stick
itself. If a tile opens the fallback page instead of the app, the app is
either not installed or its package name differs on your stick; check
*Install the apps* below and tell Atlas the exact app name.

## Install the apps (if they are not on the stick yet)

First check the stick can sideload at all: **Settings → My Fire TV → About →
Software version**. If it says **Vega OS** (2026 Fire TV Stick 4K 3rd gen,
2026 Fire TV Stick HD), sideloading is impossible and Stremio cannot be
installed — Jellyfin still works from the Appstore. If it says **Fire OS**,
you're good.

**Jellyfin (easy — it's in the store):**
1. Fire TV home → Find → Search → type `Jellyfin`.
2. Install **Jellyfin for Fire TV** (publisher: Jellyfin), free.
3. Open it — it auto-detects servers on the same wifi, or enter
   `http://192.168.1.42:8096` by hand. Sign in, or use Quick Connect
   (6-digit code from the Jellyfin dashboard on the laptop).

**Stremio (sideload — it's not in the Amazon Appstore):**
1. **Settings → My Fire TV → Developer Options → Apps from Unknown Sources → ON.**
   (On newer Fire OS this is per-app: **Settings → Applications → Install
   Unknown Apps → Downloader → Allow**.)
2. Search the Appstore for **Downloader** (by AFTVnews) and install it.
3. Open Downloader, type `stremio.com/downloads` in the address bar, open the
   **Android TV** section and download the ARM APK (the TV build — not the
   phone build). Choose **Install**, then **Open**.
4. Sign in to Stremio and add your addons. Sideloaded Stremio does not
   auto-update — repeat the steps when you want a newer version.
5. If the direct link is easier: `dl.strem.io/android/` hosts the APKs, but
   the downloads page is the safe source — only ever install from
   `stremio.com` / `dl.strem.io`.

**YouTube, Prime Video, Netflix** are preinstalled or in the Appstore on
every Fire TV Stick — search and install if one is missing.

## Drawing board — how sync works

- One shared board, room `family`. Open `draw.html` on any phone or on the
  TV; everyone sees the same strokes.
- Sync uses Supabase Realtime **Broadcast** (channel `tv-draw:family`) on the
  existing bet-logger project — no database table needed. Strokes are also
  saved in each device's local storage, so the board survives a reload.
- A device that just joined asks the room for the current board, so a phone
  that opens late still sees what's already drawn.
- The status pill at the top says **● Live** when the realtime channel is
  connected, or **● This device only** when it can't reach Supabase (strokes
  still draw and save locally, and sync with other tabs on the same device).
- `?room=<name>` opens a different board; `?kiosk=1` hides the toolbar (the
  TV home tile uses this); `?transport=local` forces the local-only path.
- The Supabase URL and public key live in `config.js` (publishable key only —
  never a service key).

## What Should We Watch? — loading your real library later

The picker reads `data/watchlist.json` — right now a starter list of 30
titles. It cannot query the Jellyfin server directly: the page is served over
`https` and the server is `http` on the LAN, and browsers block that.

To replace the starter list with your own library:

1. On the laptop, get a Jellyfin API key: Jellyfin dashboard → API Keys →
   New API Key.
2. Fetch the movies (from the laptop or any machine on the wifi):
   `curl "http://192.168.1.42:8096/Items?Recursive=true&IncludeItemTypes=Movie&Fields=Genres,RunTimeTicks,ProductionYear&api_key=YOUR_KEY"`
3. Convert each item to this shape and save as `data/watchlist.json`:
   `{"title": "...", "year": 2004, "minutes": 123, "genres": ["Romance"],
   "moods": ["cozy"], "who": ["couple"]}`
   Moods are one or more of `funny`, `thrilling`, `feel-good`, `scary`,
   `action`, `cozy`. `who` is one or more of `couple`, `family`, `solo`.
   Minutes = `RunTimeTicks / 600000000`, rounded.
4. Push to `main` — the picker loads the new list on next open.

## Deploy

Cloudflare Pages project **`tv-home`**, connected to
`milkmelove/tv-home`, branch `main`, no build command, output directory =
repo root. Live at **https://tv-home-cab.pages.dev/**.

## Things to test on the real TV

- Open the URL in Silk: clock, weather and all 7 tiles render full-screen.
- Arrow keys on the Fire remote move the focus box between tiles; OK opens.
- Each app tile: does it open the app, or fall back to the web page?
- Drawing board: open it on the TV and on a phone at the same time, draw on
  the phone, confirm the stroke appears on the TV within a second.
- Movie picker: pick a mood and get a suggestion; check the suggestion makes
  sense for the answers given.
