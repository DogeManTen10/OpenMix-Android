<div align="center">
  <img src="docs/assets/icon-default.png" alt="OpenMix" width="100" />
  <h1>OpenMix for Windows PC, Android, Foldables, Wear OS &amp; Google TV</h1>
  <p><strong>An unofficial, 100% local fan suite that brings physical DropMix boards and cards back to life on Windows PC, Android, Foldables, Wear OS watches, Google TV, and Wi-Fi browsers.</strong></p>

  <p>
    <img src="https://img.shields.io/badge/Platform-Windows%20PC%20%7C%20Android%20%7C%20Foldables%20%7C%20Wear%20OS%20%7C%20Google%20TV-00BFF3?style=for-the-badge" alt="Platforms" />
    <img src="https://img.shields.io/badge/.NET-9.0%20PC%20%26%20Android-A855F7?style=for-the-badge" alt=".NET 9 PC & Android" />
    <img src="https://img.shields.io/badge/License-GPL--3.0-22C55E?style=for-the-badge" alt="GPL-3.0" />
  </p>

  <p>
    <em>Based on the original Windows <a href="https://github.com/unisasquatch/OpenMix"><strong>OpenMix</strong> by unisasquatch</a>.</em>
  </p>
</div>

> **Disclaimer & Copyright Notice:** OpenMix is a fan-made preservation project and is not affiliated with, endorsed by, or connected to Hasbro or Harmonix. "DropMix" is a trademark of its owners and is used here only to describe compatibility.
>
> **No Copyrighted Game Assets Distributed:** This repository contains **source code only**. No DropMix audio files (`.ogg`, `.mogg`, `.wav`), card art archives (`openmix_content.zip`), OBB files, or prebuilt APKs containing copyrighted assets are hosted or distributed here. All game assets are excluded via [`.gitignore`](.gitignore) — supply your own legally owned copy locally when building.

---

## Screenshots

### Windows PC (`OpenMix.Host`)
<p align="center">
  <img src="docs/assets/pc-freestyle.jpg" alt="OpenMix PC Freestyle 5-Card Live Stage" width="97%" />
</p>
<p align="center">
  <img src="docs/assets/pc-wild-stems.jpg" alt="OpenMix PC Wild Card 2K HD View with 4-Channel Solo Stem Mixer" width="48%" />
  <img src="docs/assets/pc-visualizer.jpg" alt="OpenMix PC Gallery Showcase Visualizer Screensaver" width="48%" />
</p>
<p align="center">
  <img src="docs/assets/pc-collection.jpg" alt="OpenMix PC Collection with Upscaled 512x512 HD Pack Icons" width="48%" />
  <img src="docs/assets/pc-themes.jpg" alt="OpenMix PC 6 Curated UI Themes Picker" width="48%" />
</p>
<p align="center">
  <img src="docs/assets/pc-settings.jpg" alt="OpenMix PC Settings with F11 Fullscreen and Live Windows App Icon Switcher" width="64%" />
</p>

### Android — Folded (Pixel 11 Pro Fold)
<p align="center">
  <img src="docs/assets/phone-folded-home.jpg" alt="OpenMix Android Folded Main Menu" width="32%" />
  <img src="docs/assets/phone-folded-collection.jpg" alt="OpenMix Android Folded Collection" width="32%" />
  <img src="docs/assets/phone-folded-mixes.jpg" alt="OpenMix Android Folded Saved Mixes" width="32%" />
</p>
<p align="center">
  <img src="docs/assets/phone-folded-freestyle.jpg" alt="OpenMix Android Folded Freestyle 5-Card Mix" width="48%" />
  <img src="docs/assets/phone-folded-modes.jpg" alt="OpenMix Android Folded 7 Game Modes" width="48%" />
</p>

### Android — Unfolded (Pixel 11 Pro Fold)
<p align="center">
  <img src="docs/assets/phone-unfolded-freestyle.jpg" alt="OpenMix Android Unfolded Freestyle" width="24%" />
  <img src="docs/assets/phone-unfolded-home.jpg" alt="OpenMix Android Unfolded Main Menu" width="24%" />
  <img src="docs/assets/phone-unfolded-collection.jpg" alt="OpenMix Android Unfolded Collection" width="24%" />
  <img src="docs/assets/phone-unfolded-mixes.jpg" alt="OpenMix Android Unfolded Saved Mixes" width="24%" />
</p>

### Wear OS Companion (Pixel Watch 4)
<p align="center">
  <img src="docs/assets/watch-wild-fader.png" alt="Wear OS Split Wild Card Fader" width="22%" />
  <img src="docs/assets/watch-aod.png" alt="Wear OS Always-On Card Display" width="22%" />
  <img src="docs/assets/watch-card-details.png" alt="Wear OS Card Details" width="22%" />
  <img src="docs/assets/watch-collection.png" alt="Wear OS Offline Collection" width="22%" />
</p>

### Google TV & Android TV
<p align="center">
  <img src="docs/assets/tv-stage.jpg" alt="OpenMix Google TV Live 5-Card Stage with Real Pulsating VU Bars" width="97%" />
</p>
<p align="center">
  <img src="docs/assets/tv-visualizer.jpg" alt="OpenMix Google TV 4K Gallery Showcase Visualizer" width="48%" />
  <img src="docs/assets/tv-art-full.jpg" alt="OpenMix Google TV Full-Screen Card Art Viewer" width="48%" />
</p>
<p align="center">
  <img src="docs/assets/tv-card-menu.jpg" alt="OpenMix Google TV Compact Card Menu" width="48%" />
  <img src="docs/assets/tv-settings.jpg" alt="OpenMix Google TV Settings with Subwoofer Bass Heaviness and Classic DropMix Mode" width="48%" />
</p>

---

## Apps in This Suite

### 1. OpenMix Android (`src/OpenMix.Android`)
A full standalone DropMix player for Android phones, tablets, and foldables:
- **Physical DropMix Board via Bluetooth LE** — fast NFC card reads, synced LED lighting, Wild card breakdown transitions, and live board battery monitoring.
- **Android 16/17 Live Update Status-Bar Chip** — displays real-time board battery level with color-coded progress segments.
- **Foldable & Flex Mode Support** — automatically adapts when folded halfway into a tabletop DJ deck with 4 live momentary DSP FX pads (`FILTER`, `CRUSH`, `ECHO`, `WAH`) and hinge-snap haptics.
- **7 Game Modes** — Clash, Party, Puzzle, Freestyle, **Overdrive**, MixGrid, and **8-Player Showdown**.
- **Duplicate NFC Card Remapper (Custom Cards) & Custom Wild Cards** — bind any duplicate physical card to custom `.ogg`/`.wav` stems, custom transitions, custom cover art, and full metadata (with 1-tap reset).
- **Digital Cards** — Enable the setting and unlock a whole digital library of every card in the game 
- **Collection + On-Device GPU AI Upscaler** — tap any card to preview its audio; hold to expand full-screen with real-time WebGL2 **Anime4K** `2× / 4× / 8×` restoration & sharpening.
- **Wi-Fi Web Remote** — friends on the same Wi-Fi join at `http://<phone-ip>:5050` with a scrollable all-30-packs Freestyle browser and full multiplayer controls.
- **Seamless Phone ↔ Google TV Audio Handoff** — when Google TV connects in Companion Mode, a 1-tap **`📺 TV AUDIO` / `📱 PHONE AUDIO`** pill appears right on the Freestyle top bar, menus, and Settings to hand off audio mid-song on the exact same beat (automatically playing the official OG card on TV if a custom physical card is on the board).
- **Personalization & 6 Curated UI Themes** — Starts in **Classic DropMix** by default, with 5 additional switchable UI themes (**OpenMix Neo**, **Material 3 Expressive** with live Material You wallpaper colors, **HyperDeck OS** full layout overhaul, **Solar Flare**, and **Vaporwave 1984**), 10 curated app icons, audio-reactive visualizer screensaver (with Unfolded-exclusive **Edge-to-Edge Art** mode), Wild card 4-channel solo stem mixer (`Lead`, `Loop`, `Beat`, `Bass`), adjustable Freestyle card box sizing, and direct mix export to your phone's `Downloads` folder.
- **Classic DropMix Mode** — toggle in PC, Mobile, or Google TV **Settings** to hide extra modes and keep only the original 4 DropMix modes (**Freestyle**, **Puzzle**, **Party**, and **Clash**).

### 4. OpenMix PC (`src/OpenMix.Host`)
Everything built for Android — ported cleanly back to a native **Windows 10/11 desktop app** (Photino WebView2 + Windows Bluetooth LE board + NAudio playback + LAN Wi-Fi phone host):
- **All 6 UI Themes & Classic DropMix Default** — launches in **Classic DropMix** on fresh installs, with live switching to **OpenMix Neo**, **Material 3 Expressive**, **HyperDeck OS**, **Solar Flare**, and **Vaporwave 1984**.
- **Native Windows Controls** — press **`F11`** (or click **Fullscreen** in Settings) for instant native fullscreen, and change the live Windows title-bar & taskbar icon on the fly across **10 curated icons** right from Settings.
- **4-Channel Wild Card Solo Stem Console** — inspect any Wild card in the Collection to view its exact 4 instruments (`Lead`, `Loop`, `Beat`, `Bass`) with instant background pre-warming and 1-click isolated single-stem playback.
- **Audio-Reactive Visualizer Screensaver & 440 Digital Cards** — full desktop visualizer (`Gallery Showcase`, `Spectrum Stage`, `Immersive Pulse`), optional local HD art (`card_hd/` for Collection zoom & Visualizer, `hd_icons/` for crisp 512×512 Collection pack icons), live Freestyle Studio FX pads & key/tempo controls, and seamless Wi-Fi browser multiplayer.

### 2. OpenMix Wear (`src/OpenMix.Wear`)
A 100% native, pure gesture-controlled circular AMOLED companion for Wear OS 3 / 4 / 5 / 6 watches (`armeabi-v7a` + `arm64-v8a`):
- **Google TV & Phone Auto-Discovery** — finds both your **OpenMix Google TV** and **OpenMix Phone** automatically over Wi-Fi (directed-subnet UDP `:5051` + fast `/24` LAN `:5050` sweep) with a 1-tap **`📺 Switch TV / Phone`** picker in the Quick DJ Menu.
- **Pure Always-On Card Display** with live volume-gauge bezel rings and tempo-synced breathing.
- **Half-and-Half Wild Card Faders** — swipe down/up on the left half for the left instrument (`LEAD` / `LOOP` / `BEAT`) and on the right half for the right instrument (`LOOP` / `BEAT` / `BASS`).
- **Live Clock-Screen Song Notification** — native `PROMOTED_ONGOING` indicator showing the last played song while OpenMix is open on your phone, automatically clearing when disconnected.
- **100% Offline Saved Mixes & 440-Card Collection** — automatically caches all 30 packs, saved mixes, and all 440 card artworks on the watch with tap-to-expand full-screen art and **Play on Phone / Board** shortcuts.

#### Wear OS Gesture Reference
| Gesture | Action |
|---|---|
| **Watch Crown / Swipe L-R** | Cycle across every card currently on the board |
| **Swipe Down / Up** | Live vertical volume fader (splits left/right on Dual Wild cards) |
| **Single Tap** | Open full Card Details (art, illustrator, artist, BPM, key, genre, year, pack) |
| **Double Tap** | Mute / unmute stem (or snap to `0 dB` while volume fader is visible) |
| **Triple Tap** | Solo / un-solo that card across the whole board |
| **Left-Edge Swipe Right** | Native Wear OS swipe-back across overlays & lists |
| **Shake Wrist** | Trigger a DropMix transition |
| **Long Press** | Quick DJ Menu (Crown BPM Dial, Mixes & Collection, Reset All `0 dB`, Surprise Mix, Pause, settings) |

### 3. OpenMix Google TV (`src/OpenMix.TV`)
A hybrid **Standalone + Seamless Phone Companion** living-room TV app for Google TV & Android TV (`armeabi-v7a` + `arm64-v8a`, Leanback banner included):
- **Hybrid Standalone + Beat-Locked Companion Mode** — runs **Standalone** on your TV (Bluetooth LE DropMix board, 48 kHz HDMI audio, Wi-Fi Web Remote host, Wear OS watch auto-discovery) OR links with **OpenMix Android** over Wi-Fi with pre-warmed, beat-locked **seamless Phone ↔ TV audio handoff** (and automatic OG-card fallback for custom physical cards).
- **Subwoofer Bass Heaviness DSP (`0` to `+12 dB`)** — real-time 78 Hz tactile low-shelf + gentle 210 Hz anti-mud dip + headroom guard in TV **Settings** so under-seat subwoofers hit deep without muddying vocals or melody.
- **Real 30 fps Per-Stem Pulsating Bars & Wild Colors** — latency-compensated per-stem VU meters that track what each individual stem is actually playing, with authentic per-slot Wild card dual colors (`Yellow+Red`, `Red`, `Red+Blue`, `Blue`, `Blue+Green`) and a living 5-stem concert lighting backdrop.
- **Redesigned 4-Style 4K Visualizer** — switchable with `▲ ▼` (`PRISM STAGE` with pixel-aligned 5-stem equalizer columns, `RADIAL ORB`, `NEON WAVES`, `GALLERY SHOWCASE`) + `◀ ▶` touchpad card spotlighting.
- **Full D-Pad Experience, Classic DropMix Mode & Responsive TV Fit** — native zero-lag 7-mode HUDs (or 4 classic DropMix modes with **Classic DropMix Mode** enabled), DropMix shield **Badge Unlocked** popups, compact card menu with **Full-Screen Big Card Art Viewer**, **TV UI Size** + **Overscan Safe Margin** controls, `+ SAVE MIX`, and scannable **Join QR Code**.

---

## Building From Source

Requires **.NET 9 SDK** with the `android` workload (`dotnet workload install android`).

```powershell
# Build & Publish OpenMix PC (Windows 10/11 self-contained desktop app)
dotnet publish src/OpenMix.Host/OpenMix.Host.csproj -c Release -r win-x64 --self-contained true -o dist/OpenMix-PC

# Build OpenMix Android (Phone & Foldable)
dotnet build src/OpenMix.Android/OpenMix.Android.csproj -c Debug

# Build OpenMix Wear (Wear OS 3/4/5/6, armeabi-v7a + arm64-v8a)
dotnet build src/OpenMix.Wear/OpenMix.Wear.csproj -c Debug

# Build OpenMix Google TV (Android TV / Google TV, armeabi-v7a + arm64-v8a)
dotnet build src/OpenMix.TV/OpenMix.TV.csproj -c Debug
```

### Installing on Android, Wear OS & Google TV via ADB

```powershell
# Install phone APK
adb install --no-incremental -r src/OpenMix.Android/bin/Debug/net9.0-android/com.DogeManTen.OpenMixAndroid-Signed.apk

# Install Wear OS APK over Wireless Debugging
adb pair <WATCH_IP>:<PAIR_PORT> <6_DIGIT_CODE>
adb connect <WATCH_IP>:<CONNECT_PORT>
adb -s <WATCH_IP>:<CONNECT_PORT> install --no-incremental -r src/OpenMix.Wear/bin/Debug/net9.0-android/com.DogeManTen.OpenMixWear-Signed.apk
adb -s <WATCH_IP>:<CONNECT_PORT> shell pm grant com.DogeManTen.OpenMixWear android.permission.POST_NOTIFICATIONS

# Install Google TV APK over Wireless ADB
adb connect <TV_IP>:5555
adb -s <TV_IP>:5555 install --no-incremental -r src/OpenMix.TV/bin/Debug/net9.0-android/com.DogeManTen.OpenMixTV-Signed.apk
```

---

## Credits & License

- **Original Windows OpenMix** by **[unisasquatch](https://github.com/unisasquatch/OpenMix)** — Huge credit and thanks to `unisasquatch` for building the core DropMix Bluetooth LE board protocol (`OpenMix.Board`), card database (`OpenMix.Cards`), audio mixing engine (`OpenMix.Audio`), game modes (`OpenMix.Game`), and asset importer (`OpenMix.Importer`) that made this Android & Wear OS suite possible!
- **Android, Foldable, Web Remote & Wear OS Suite** by **DogeManTen**.
- **On-device Collection Art Upscaling** powered by MIT-licensed [Anime4K](https://github.com/bloc97/Anime4K) WebGL2 shaders.
- See [`docs/BOARD.md`](docs/BOARD.md), [`docs/PROVENANCE.md`](docs/PROVENANCE.md), and [`THIRD_PARTY.md`](THIRD_PARTY.md) for technical documentation and third-party notices.
- Licensed under **GNU General Public License v3.0** — see [`LICENSE`](LICENSE).
