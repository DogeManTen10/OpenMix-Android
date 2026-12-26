<div align="center">
  <img src="docs/assets/icon-default.png" alt="OpenMix" width="100" />
  <h1>OpenMix</h1>
  <p><strong>An unofficial, 100% local fan suite bringing DropMix boards, cards, and live mixing to Windows PC, Android, Foldables, Wear OS, and Google TV.</strong></p>

  <p>
    <img src="https://img.shields.io/badge/Platform-Windows%20PC%20%7C%20Android%20%7C%20Wear%20OS%20%7C%20Google%20TV-00BFF3?style=for-the-badge" alt="Platforms" />
    <img src="https://img.shields.io/badge/.NET-9.0-A855F7?style=for-the-badge" alt=".NET 9" />
    <img src="https://img.shields.io/badge/License-GPL--3.0-22C55E?style=for-the-badge" alt="GPL-3.0" />
  </p>

  <p><em>Based on the original Windows <a href="https://github.com/unisasquatch/OpenMix"><strong>OpenMix</strong> by unisasquatch</a>.</em></p>
</div>

> **Disclaimer:** Unofficial fan preservation project — not affiliated with or endorsed by Hasbro or Harmonix.
> **Source Code Only:** No copyrighted DropMix audio, card art, OBBs, or prebuilt APKs are distributed here. Supply your own legally owned assets locally when building.

---

## Screenshots

### Windows PC (`OpenMix.Host`)
<p align="center">
  <img src="docs/assets/pc-classic-freestyle.jpg" alt="OpenMix PC Freestyle" width="97%" />
</p>
<p align="center">
  <img src="docs/assets/pc-classic-wild-stems.jpg" alt="OpenMix PC Wild Card Stem Mixer" width="48%" />
  <img src="docs/assets/pc-classic-visualizer.jpg" alt="OpenMix PC Visualizer Screensaver" width="48%" />
</p>
<p align="center">
  <img src="docs/assets/pc-classic-collection.jpg" alt="OpenMix PC Collection" width="48%" />
  <img src="docs/assets/pc-classic-settings.jpg" alt="OpenMix PC Settings" width="48%" />
</p>

### Android — Folded &amp; Unfolded (Pixel 11 Pro Fold)
<p align="center">
  <img src="docs/assets/phone-folded-home.jpg" alt="Android Folded Menu" width="32%" />
  <img src="docs/assets/phone-folded-collection.jpg" alt="Android Folded Collection" width="32%" />
  <img src="docs/assets/phone-folded-mixes.jpg" alt="Android Folded Mixes" width="32%" />
</p>
<p align="center">
  <img src="docs/assets/phone-folded-freestyle.jpg" alt="Android Folded Freestyle" width="48%" />
  <img src="docs/assets/phone-folded-modes.jpg" alt="Android Folded Modes" width="48%" />
</p>
<p align="center">
  <img src="docs/assets/phone-unfolded-freestyle.jpg" alt="Android Unfolded Freestyle" width="24%" />
  <img src="docs/assets/phone-unfolded-home.jpg" alt="Android Unfolded Menu" width="24%" />
  <img src="docs/assets/phone-unfolded-collection.jpg" alt="Android Unfolded Collection" width="24%" />
  <img src="docs/assets/phone-unfolded-mixes.jpg" alt="Android Unfolded Mixes" width="24%" />
</p>

### Wear OS Companion (Pixel Watch 4)
<p align="center">
  <img src="docs/assets/watch-wild-fader.png" alt="Wear OS Wild Card Fader" width="22%" />
  <img src="docs/assets/watch-aod.png" alt="Wear OS Always-On Display" width="22%" />
  <img src="docs/assets/watch-card-details.png" alt="Wear OS Card Details" width="22%" />
  <img src="docs/assets/watch-collection.png" alt="Wear OS Collection" width="22%" />
</p>

### Google TV &amp; Android TV
<p align="center">
  <img src="docs/assets/tv-stage.jpg" alt="Google TV Stage" width="97%" />
</p>
<p align="center">
  <img src="docs/assets/tv-visualizer.jpg" alt="Google TV Visualizer" width="48%" />
  <img src="docs/assets/tv-art-full.jpg" alt="Google TV Full-Screen Card Art" width="48%" />
</p>
<p align="center">
  <img src="docs/assets/tv-card-menu.jpg" alt="Google TV Card Menu" width="48%" />
  <img src="docs/assets/tv-settings.jpg" alt="Google TV Settings" width="48%" />
</p>

---

## Core Features (PC &amp; Android)

- **7 Game Modes + Classic DropMix Mode:** Clash, Party, Puzzle, Freestyle, **Overdrive**, MixGrid, **8-Player Showdown**, and **DropHero 5-Lane** rhythm mode — or switch to **Classic DropMix Mode** for the original 4 modes.
- **Endless Auto-DJ Mode:** Continuously builds and evolves harmonic &amp; BPM-matched 4–5 card mixes (smooth stem swaps, 4-bar breakdown drops, Wild pivots, configurable 8/16/32-bar pace &amp; genre filter) — runs natively in the background on Android with screen off and native **Lock-Screen Media Player controls** (Swap, Play/Pause, Next Mix, Save Mix, Stop).
- **Physical Board &amp; 440 Digital Cards:** Play with a real Bluetooth LE DropMix board or enable **Digital Cards** with **Smart Mix (`✨ SMART`)** Camelot-wheel harmonic &amp; BPM suggestions.
- **Custom Card Remapper, Card Printer &amp; Two-Way Sync:** Remap duplicate NFC cards (custom art, metadata, `.ogg`/`.wav` stems, or 4-stem Wilds), print authentic **63×88mm @ 300 DPI** DropMix cards with every pack icon, and sync **Saved Mixes + Custom Cards** two-way between PC and Android over Wi-Fi (`· FROM PHONE` / `· FROM PC` tags).
- **DropMix Card Art Generator (Local AI Audio Listener + 84 Offline Styles):** Optional local CUDA GPU AI engine listens to your custom song (Whisper lyrics + librosa BPM/key/bass/mood analysis) to paint authentic non-AI-looking DropMix card art across **20 human art mediums**, alongside **84 instant offline styles** across 7 swipeable pages.
- **Live Freestyle Studio, Lyrics &amp; Recording (`● REC`):** Live BPM/Key (Major/Minor), split Wild stem faders, momentary DSP FX (`FILTER`, `CRUSH`, `ECHO`, `WAH`), synced **Live Lyrics**, uncompressed **`.wav` audio** and **video mix recording**.
- **Discord Rich Presence:** Native Discord RPC on PC and Android showing your live mode or **Auto-DJ** status, BPM/Key, current mashup tracks, and real cover art (Apple Music HD + `dropmixin.com` Wiki art).
- **6 UI Themes, 15+ App Icons &amp; Swipeable Settings:** Starts on **Classic DropMix**, with live switching to **OpenMix Neo**, **Material 3 Expressive** (live Material You palette on Android), **HyperDeck OS**, **Solar Flare**, and **Vaporwave 1984**, plus swipe-paginated Settings that adapt to every screen size.

---

## Apps in This Suite

### 1. OpenMix PC (`src/OpenMix.Host`)
Native Windows 10/11 desktop app (Photino WebView2 + Windows Bluetooth LE + NAudio + LAN Host):
- **Song-to-Card Studio &amp; Local AI Art:** Drop any `.mp3`/`.wav`/`.ogg`/`.flac` to auto-detect BPM &amp; key, cut a 4/8/16-bar playable loop, and generate custom DropMix card art locally on your GPU (and share GPU art generation with Android over Wi-Fi).
- **Native PS5 DualSense &amp; Xbox Controller Engine:** Built-in Windows HID (DualSense USB &amp; Bluetooth) + XInput with beat-synced card-matched rumble, **DualSense Lightbar** card color sync, **Adaptive Triggers**, **Controller Speaker SFX**, circular menu cursor, beat-bouncing Freestyle slot highlight, and `○`/`B` universal back navigation.
- **PC-Exclusive Modes &amp; Fullscreen:** **DropBeat Mode** (dual-saber rhythm mode), 1-click **OpenXR PCVR** launcher, true borderless fullscreen (`F11` / `Alt+Enter`), **Online Room** sharing over the internet, and **Visualizer Screensaver**.
- **Full Ecosystem &amp; Private Wi-Fi Updater Host:** Auto-discovers on LAN (`UDP :5051`) for **Wear OS watches**, Android's **`PC REMOTE`**, 2-way Saved Mixes &amp; Remap Sync, and serves private local Wi-Fi APK updates (`/update` + QR code) to your Android devices.

### 2. OpenMix Android (`src/OpenMix.Android`)
Standalone DropMix player for Android phones, tablets, and foldables (`arm64-v8a`, optimized compressed `.ogg` asset pack):
- **Background Auto-DJ &amp; Pixel Lock-Screen Media Player:** When **Auto-DJ** is enabled, audio &amp; live mixing keep running with the screen off or in other apps, complete with a native Android **`MediaSession`** notification showing live card art, Swap, Play/Pause, Next Mix, Save Mix, and Stop controls.
- **Foldable, Flex Mode &amp; Unfolded Visualizer:** Adapts cleanly across slab phones, folded cover screens, unfolded inner displays, and half-folded tabletop DJ mode; the **Visualizer Screensaver** and **Edge-to-Edge Art** frame unlock exclusively on unfolded foldables (and PC).
- **Private In-App Wi-Fi Updater &amp; Notifications:** Automatically checks your PC on Wi-Fi in the background, sends a native Android notification when a newer build is ready, and installs updates in-app with live progress.
- **Live `PC REMOTE`, Sync &amp; System Integration:** One-tap wireless PC control, two-way Saved Mixes &amp; Custom Card sync, Android **Live Update** board battery chip, live Material You theming, switchable launcher icons, and seamless **Phone ↔ Google TV** beat-locked audio handoff.

### 3. OpenMix Wear (`src/OpenMix.Wear`)
Native gesture-driven circular AMOLED companion for Wear OS 3–6 watches (`armeabi-v7a` + `arm64-v8a`):
- **Multi-Host Auto-Discovery:** Automatically finds your **OpenMix PC**, **Phone**, and **Google TV** over Wi-Fi with 1-tap switching in the Quick DJ Menu.
- **Always-On Card Display &amp; Split Wild Faders:** Shows the active card with tempo-synced volume rings; swipe up/down on the left or right half of a Wild card to mix each instrument independently.
- **Clock-Screen Song Indicator:** Live ongoing notification showing the latest card played while connected, clearing cleanly on disconnect.
- **Full Offline Cache:** Stores all 440 card artworks, 30 packs, and saved mixes on the watch with tap-to-expand art and **Play on Board** shortcuts.
- **Quick Gestures:** Crown / swipe L–R to cycle slots · single tap for Card Details · double tap to mute / snap `0 dB` · triple tap to solo · shake wrist for DropMix transition · long press for Quick DJ Menu (BPM dial, Surprise Mix, Pause).

### 4. OpenMix Google TV (`src/OpenMix.TV`)
Hybrid **Standalone + Seamless Phone Companion** living-room app for Google TV &amp; Android TV (`armeabi-v7a` + `arm64-v8a`):
- **Standalone or Companion:** Connects directly to a Bluetooth LE DropMix board over 48 kHz HDMI audio, or links with OpenMix Android over Wi-Fi for beat-locked Phone ↔ TV audio handoff (with automatic OG-card fallback for custom physical cards).
- **Subwoofer Bass Heaviness DSP (`0` to `+12 dB`):** Real-time 78 Hz low-shelf boost with a 210 Hz anti-mud dip so living-room subwoofers hit hard without muddying vocals.
- **Live 30 fps VU &amp; 4-Style 4K Visualizer:** Per-stem VU meters with authentic Wild dual-slot colors and 4 switchable visualizers (`Prism Stage`, `Radial Orb`, `Neon Waves`, `Gallery Showcase`).
- **Living-Room D-Pad UI:** Native 7-mode (or Classic 4-mode) HUDs, DropMix shield badge popups, full-screen card art viewer, `+ SAVE MIX`, Join QR code, and TV UI Size / Overscan Safe Margin controls.

---

## Optional Local HD Artwork

Standard `384×384` thumbnails keep scrolling instant, while optional user-upscaled assets placed locally are picked up automatically:
- **`cardassets/card_hd/`** — Used only in Collection Full-Screen Art and Visualizer Screensaver.
- **`assets_raw/hd_icons/`** — Crisp `512×512` playlist pack icons in Collection.

---

## Building From Source

Requires **.NET 9 SDK** (plus `dotnet workload install android` for Android, Wear OS, and Google TV).

```powershell
# Windows PC (self-contained)
dotnet publish src/OpenMix.Host/OpenMix.Host.csproj -c Release -r win-x64 --self-contained true -o dist/OpenMix-PC

# Android (Phone & Foldable)
dotnet build src/OpenMix.Android/OpenMix.Android.csproj -c Release

# Wear OS
dotnet build src/OpenMix.Wear/OpenMix.Wear.csproj -c Release

# Google TV / Android TV
dotnet build src/OpenMix.TV/OpenMix.TV.csproj -c Release
```

---

## Credits &amp; License

- **Original Windows OpenMix** by **[unisasquatch](https://github.com/unisasquatch/OpenMix)** — core BLE board protocol (`OpenMix.Board`), card database (`OpenMix.Cards`), audio engine (`OpenMix.Audio`), game modes (`OpenMix.Game`), and asset importer (`OpenMix.Importer`).
- **Windows PC UI Port, Android, Foldable, Google TV, Web Remote &amp; Wear OS Suite** by **DogeManTen**.
- Technical docs &amp; notices: [`docs/BOARD.md`](docs/BOARD.md), [`docs/PROVENANCE.md`](docs/PROVENANCE.md), [`THIRD_PARTY.md`](THIRD_PARTY.md).
- Licensed under **GNU General Public License v3.0** — see [`LICENSE`](LICENSE).
