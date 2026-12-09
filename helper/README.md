# stole.cc Helper

A small menu bar app for the Mac that lets **stole.cc/player** show what the Mac is playing, as a visualizer, exactly on the beat.

The app does three things:

- **It listens to the Mac's sound and passes it to the page.** Nothing is recorded or kept. The page analyses the sound itself, the same way the homepage analyses a song it plays.
  - On macOS 14.2 and later this uses Core Audio's process tap. It only needs the permission to record system audio.
  - On macOS 13 to 14.1 it uses ScreenCaptureKit, which needs the screen recording permission.
- **It asks Apple Music what's playing:** title, artist, album, the position in the song and the cover.
  - Each piece is asked for on its own, so one that Music won't give doesn't take the rest with it. When something fails, the menu says what Music answered.
  - It also listens to the note Music sends the whole Mac on every new song, play and pause (`com.apple.Music.playerInfo`). That needs no permission and covers songs that aren't in the library.
- **Prices for the player's side panel, in US dollars:** Bitcoin and Solana from CoinGecko, VWCE from Yahoo Finance (it trades in euros, so it is turned into dollars at the current rate), once a minute, only while a player has the panel on.
- **It passes the page's buttons on to Apple Music:** next, previous and play/pause.

The page talks to the app over a WebSocket on `127.0.0.1:47321`. Only pages from stole.cc and from the Mac itself may connect. On the same port, the app also serves the player page, fetched from stole.cc, to a browser on the same Mac.

Two more things the app can do, each switched on in its menu:

- **Phone as remote** ("Handy als Fernbedienung"). The app serves a remote for the phone on the home network, at a secret address that it shows as a QR code (in the menu and in the player's settings). The phone gets the cover, title, progress, skip, pause and volume buttons, and control of what the screen shows: visualizer, lyrics, colours and drops. It never gets the sound. The phone has to be on the same Wi-Fi; the remote listens on port `47322`.
- **Live on stole.cc** ("Live auf stole.cc zeigen"). The app writes what's playing to [Lanyard](https://github.com/Phineas/lanyard), which already shows your Discord status on stole.cc. The homepage then shows it in the live strip above the deck.
  - To get a Lanyard key, ask the Lanyard bot on Discord with `.apikey`. Enter it in the menu under "Lanyard-Schlüssel"; the app keeps it in the keychain.
  - With it, the app also publishes what was played, for **Recently played** on the homepage (with search). Last.fm needs Pro even for recent tracks now, so this history comes from the Mac instead. It combines two sources:
    - Apple Music's own "played date" of every song in the library. The app reads it at the start and every half hour, so plays on the iPhone count once iCloud brings them over.
    - Every song the app hears playing for 30 seconds (or half the song, if shorter), including songs that aren't in the library.
  - It writes three Lanyard values: `recent` (the newest 30 plays), `hist` and `hist0…` (the newest 1,200 songs with when each last played, compressed). The app keeps its own copy in `~/Library/Application Support/stole.cc Helper/history.json`.
  - Switch it off in the menu with **„Zuletzt gehört“ auf stole.cc**. That also takes the values off Lanyard.

## Install

1. Download `stole-helper.zip` from the [helper release](https://github.com/philnotx-web/cmdsite/releases/tag/helper).
2. Unzip it, move **stole.cc Helper** to Applications and open it.
   - The app is signed for local use only, not by an Apple developer ID. The first time, macOS refuses to open it.
   - To open it anyway, go to **System Settings → Privacy & Security** and click **Open Anyway**.
3. When macOS asks, allow **system audio recording** and controlling **Music**.
4. A waveform appears in the menu bar. Open the player from its menu (**stole.cc/player öffnen**), and the page connects by itself.
   - The menu opens the player from the Mac itself, at `http://127.0.0.1:47321/player/`. The app fetches the page's files from stole.cc and passes them on.
   - Why: Safari won't let a page from https://stole.cc talk to an app on the Mac (`ws://127.0.0.1` counts as mixed content), and Chrome asks first. A page from the Mac itself may talk to it in every browser.

The menu shows whether sound arrives, what Music plays and how many pages are connected. It also has these options:

- **Handy als Fernbedienung** and **QR-Code fürs Handy:** the phone remote.
- **Live auf stole.cc zeigen** and **Lanyard-Schlüssel:** what plays and what was played, on the homepage.
- **„Zuletzt gehört“ auf stole.cc:** the Recently played history (on by default once Live is on).
- **Nur Apple Music hören:** listen only to Music, not to other apps.
- **Beim Anmelden starten:** start the app at login.
- **Datenschutz-Einstellungen:** a shortcut to the permissions.

## Build it yourself

You need Xcode or its command line tools (`xcode-select --install`).

```sh
helper/build.sh        # → helper/build/stole.cc Helper.app and stole-helper.zip
```

An app you build yourself opens without the Gatekeeper step. The GitHub workflow `.github/workflows/helper.yml` builds the app on every change. On `main`, it puts the zip on the `helper` release.

## The protocol

Messages to the page are JSON text, except the sound:

| message | when |
|---|---|
| `{"type":"hello","version":2,"sampleRate":48000,"audio":{…},"music":{…},"remote":{…}}` | on connecting |
| `{"type":"audio","state":"on"\|"silent"\|"off"\|"denied","source":"tap"\|"stream","sampleRate":…,"message":…}` | when listening starts or stops |
| `{"type":"track","state":"playing"\|"paused"\|"stopped"\|"off"\|"denied","title","artist","album","duration","position","id"}` | every second, and right after a change |
| `{"type":"art","id":…,"data":"data:image/jpeg;base64,…"}` | for each new song; `data` is `null` when Music has no cover |
| binary | the sound: 32-bit float, mono, at `sampleRate`, in pieces of about 10 ms |
| `{"type":"remote","enabled","url","qr","phones"}` | the phone remote: on or off, its address and QR code |
| `{"type":"control","cmd","value"}` | the phone's choices for the screen: `style`, `lyrics`, `info`, `colours`, `drops` |

The page sends `{"cmd":"next"}`, `{"cmd":"previous"}`, `{"cmd":"playpause"}` or `{"cmd":"volume","value":0…100}`. It also reports what it shows with `{"cmd":"state",…}`, for the phone, and can turn the remote on or off with `{"cmd":"remote","value":true|false}`.

The phone's page (`remote.html`, inside the app) talks to `ws://<Mac>:47322/r/<secret>/ws`. It gets `hello`, `track`, `art` and `page` (what the screen shows), and sends the same commands as the player page.
