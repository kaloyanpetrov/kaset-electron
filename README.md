<div align="center">

<img src="build/icon.png" width="128" alt="Kaset icon" />

# kaset-electron

**A YouTube Music desktop player for Windows, inspired by [Kaset](https://github.com/sozercan/kaset) for macOS.**

Liquid Glass UI · Synced lyrics · Mini player · Media keys · No installer

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platform: Windows](https://img.shields.io/badge/platform-Windows%20x64-0078D6)
![Built with Electron](https://img.shields.io/badge/built%20with-Electron-47848F)
![Made mostly by AI](https://img.shields.io/badge/made%20mostly%20by-AI-8A2BE2)

</div>

---

## What is this?

[Kaset](https://github.com/sozercan/kaset) by [@sozercan](https://github.com/sozercan) is a lovely native YouTube Music client for macOS, written in Swift and SwiftUI. It only runs on Macs.

**kaset-electron** brings that experience to Windows. It's an Electron app that borrows Kaset's look, layout and feature set, and recreates its Liquid Glass surfaces on the web stack.

> [!NOTE]
> **This is not a 1:1 port.** No Swift code was carried over. The app was rewritten from scratch in JavaScript, using the original as a reference for design and behaviour. Some things look and work differently, some macOS features are missing, and a few Windows-only extras were added.

> [!IMPORTANT]
> **This is mostly an AI project.** Most of the code was written by AI coding assistants, guided, tested and curated by a human. Expect rough edges, and please report what you find.

## Features

- Sidebar with Search, Home, Explore, Charts, Moods & Genres, New Releases, Podcasts, Library, Liked Music, History, and pinned playlists and artists. It collapses with Ctrl+Alt+S.
- A frameless window with a custom title bar, a drag region, glass back and sidebar buttons, and Windows caption buttons.
- Home, Explore, Charts, Moods & Genres, and New Releases shelves, with continuation loading.
- Search with live suggestions, a top result, and filters (songs, albums, artists, playlists, videos, podcasts).
- Playlist, album, and artist pages, with Play, Shuffle, Play Next, Add to Queue, Add to Sidebar, Subscribe, and Like.
- A floating glass player bar with progress, volume, shuffle (off, on, smart), repeat (off, all, one), like and dislike, and buttons for lyrics, queue, video, and mini player. Right-click it to hide or show controls.
- A queue panel with drag to reorder, autoplay radio, and session restore.
- Synced lyrics from LRCLib, falling back to YouTube Music lyrics, in a side panel and the full-screen Now Playing view.
- A mini player that floats on top of other windows (Ctrl+Shift+M).
- Close to tray, so music keeps playing. The tray menu has playback controls and Quit, which is also in the profile menu.
- Windows media keys and the system media overlay (SMTC), via the hidden YouTube Music page's Media Session.
- Light, dark, and system appearance; a Reduce Transparency option; and the content language setting.
- `kaset://play?v=VIDEO_ID` deep links.

### Liquid Glass on Windows

Each glass surface (sidebar, player bar, panels, buttons, menus) gets its own SVG displacement map, adapted from the tiny [@real-human/liquid-glass](https://www.npmjs.com/package/@real-human/liquid-glass). The map is a small SVG of edge gradients rather than a per-pixel canvas, so it's cheap to rebuild on resize. It's applied with `backdrop-filter: url(#…)`, so content behind the glass bends at the edges the way it does on macOS 26. The surfaces stay flat, with only a faint light catch and a soft shadow. Reduce Transparency switches all of these to solid surfaces.

## Download

1. Grab the latest `Kaset-<version>-win-x64.zip` from the [Releases](https://github.com/kaloyanpetrov/kaset-electron/releases) page, or build it yourself (below).
2. Unzip it anywhere you can write to, such as Documents. Avoid `C:\Program Files`, because the app keeps its data next to the exe.
3. Run `Kaset.exe`. No installer is needed.

From then on the app updates itself: when a newer release is on GitHub, an **Update** button appears at the bottom of the sidebar. It downloads the new zip, checks it against GitHub's SHA-256 digest, installs it in the same folder (your `data` folder is kept) and restarts. You can turn off the automatic check in Settings.

> Builds are not code-signed, so Windows SmartScreen will warn you the first time. Click **More info → Run anyway**.

## Build from source

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/kaloyanpetrov/kaset-electron.git
cd kaset-electron
npm install
npm start          # run the app
npm run dev        # run with DevTools open
npm run dist       # build dist/Kaset-<version>-win-x64.zip
npm run dist:dir   # build only the unpacked folder
```

## Signing in

Click **Sign In** at the bottom of the sidebar. A Google sign-in window opens. Once you reach YouTube Music, it closes and your library, likes, history and personal Home appear.

If Google refuses to sign in inside an embedded window, use **Can't sign in? Import cookies from your browser** on any sign-in card. Copy the `cookie` request header from a signed-in music.youtube.com tab in your normal browser (F12 → Network) and paste it in.

You can browse, search and play without signing in.

### Your privacy

- Everything the app saves (settings, your Google session, cache) lives in a `data` folder next to `Kaset.exe`, not in `%APPDATA%`. To reset the app, delete that folder. To move it, move the whole Kaset folder. Your session is never sent anywhere except Google.
- The only other service the app talks to is [LRCLib](https://lrclib.net), which receives the title and artist of the current song to fetch lyrics.
- When you open the AirPlay menu, the app looks for speakers on your own network. Nothing about that leaves the network.
- There is no telemetry, analytics or tracking.
- **Treat your cookie header like a password.** Never paste it anywhere else or share it with anyone.

## Playing on a HomePod (AirPlay)

Click the AirPlay button in the player bar and pick a speaker. The PC goes quiet, and Kaset's volume control becomes the speaker's. Choose **This PC** to switch back.

- The PC and the speaker must be on the same network. The first time, Windows Firewall asks about Kaset: allow it for the type of network you are on. If the speaker connects but stays silent, this is the usual reason.
- If a HomePod refuses, open the Home app on your iPhone, go to Home Settings > Speakers & TV, and allow everyone on the same network.
- Sound arrives about 2 seconds late, so pausing, skipping and video are behind by that much.
- One speaker at a time: no multi-room, and a stereo pair of HomePods is not supported as a pair.
- Changing the volume or pausing on the HomePod itself is not reflected in Kaset, and the song doesn't show up as Now Playing on your iPhone.
- Apple TVs, Macs and other devices that ask for a pairing code don't work.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| Space | Play / pause |
| Ctrl+→ / Ctrl+← | Next / previous |
| Ctrl+↑ / Ctrl+↓ | Volume |
| Ctrl+S / Ctrl+R | Shuffle / repeat |
| Ctrl+Shift+L | Like |
| Ctrl+L / Ctrl+U | Lyrics / queue |
| Ctrl+F | Search |
| Ctrl+1 / 2 / 3 | Home / Explore / Library |
| Ctrl+Shift+M | Mini player |
| Ctrl+Shift+V | Video |
| Ctrl+Shift+R | Refresh Home |
| Ctrl+, | Settings |
| Alt+← or Ctrl+[ | Back |
| Esc | Close Now Playing, panels, menus |

## How it works

| Part | What it does |
| --- | --- |
| `src/main/ytmusic.js`, `src/main/parsers.js` | A YouTube Music InnerTube client modelled on Kaset's `YTMusicClient`, with SAPISIDHASH auth from the session cookies. |
| `src/main/player.js` | Plays audio the way Kaset does: a hidden YouTube Music page is driven through its own router, and an injected observer reports state back. The app keeps its own queue, shuffle, repeat and radio. |
| `src/main/auth.js` | Google sign-in window and the cookie-import fallback. |
| `src/main/airplay` | Finds AirPlay 2 speakers, records only Kaset's own audio and streams it from a separate process with [node-airplay](https://github.com/sonn-audio/node-airplay). |
| `src/main/lyrics.js` | Synced lyrics from LRCLib. |
| `src/renderer` | The UI, in Preact and htm with no build step. Each view loosely follows a SwiftUI view from the original app. |

## Known gaps

- Playback depends on YouTube Music's web player. If Google shows its "unusual traffic" check, the app opens that page so you can complete it, then carries on.
- macOS-only features are not ported: the Apple Intelligence command bar, AppleScript and Shortcuts, Handoff and Touch Bar.
- No Last.fm scrobbling, system-wide equalizer or taskbar thumbnail buttons yet.
- Google can block sign-in in embedded windows. The cookie import is the fallback.
- Windows only for now. It may run on macOS or Linux from source, but that isn't tested.

## Contributing

Issues and pull requests are welcome, including AI-assisted ones. Please describe what you changed and how you tested it.

## Credits

- **[Kaset](https://github.com/sozercan/kaset)** by [@sozercan](https://github.com/sozercan): the original macOS app, its design, and the ideas behind it. If you're on a Mac, use the real thing.
- **[LRCLib](https://lrclib.net)** for synced lyrics.
- **[@real-human/liquid-glass](https://www.npmjs.com/package/@real-human/liquid-glass)** (MIT): the lightweight SVG displacement map behind the Liquid Glass refraction.
- **[@sonn-audio/node-airplay](https://github.com/sonn-audio/node-airplay)** (Apache-2.0), based on Music Assistant's cliairplay, for AirPlay 2, and **[@noble/ciphers](https://github.com/paulmillr/noble-ciphers)** (MIT).
- **[Electron](https://www.electronjs.org)**, **[Preact](https://preactjs.com)** and **[htm](https://github.com/developit/htm)**.

## License

[MIT](LICENSE), like the original Kaset. The license keeps the original copyright notice from sozercan.

## Disclaimer

kaset-electron is an unofficial, community project. It is not affiliated with, endorsed by, or connected to Google, YouTube, or the original Kaset project. YouTube and YouTube Music are trademarks of Google LLC. Use it in line with YouTube's Terms of Service.
