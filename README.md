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

- **7 Game Modes + Classic DropMix Mode:** Clash, Party, Puzzle, Freestyle, **Overdrive**, MixGrid, and **8-Player Showdown** — or switch to **Classic DropMix Mode** for the original 4 modes.
- **Physical Board &amp; 440 Digital Cards:** Play with a real Bluetooth LE DropMix board or enable **Digital Cards** in Settings with **Smart Mix (`✨ SMART`)** Camelot-wheel harmonic &amp; BPM suggestions.
- **Custom NFC Card Remapper + PC ↔ Mobile Sync:** Remap any duplicate physical card (custom art, title, artist, `.ogg`/`.wav` stems, or 4-stem custom Wilds) and sync remapped cards &amp; assets two-way between PC and Android over Wi-Fi.
- **Live Freestyle Studio &amp; Recorder (`● REC`):** Live BPM/Key (Major/Minor), per-slot and split Wild stem volume sliders, momentary DSP FX (`FILTER`, `CRUSH`, `ECHO`, `WAH`), vocal/bass EQ, and real-time uncompressed **`.wav` mix recording**.
- **Collection &amp; Visualizer:** Solo any Wild card stem (`Lead`, `Loop`, `Beat`, `Bass`), trigger **`⚡ WILD TRANSITION`** stingers, browse in **3D Vinyl Crate** mode, or run the audio-reactive **Visualizer Screensaver**.
- **Discord Rich Presence:** Native Discord RPC on both PC and Android displaying your live mix, BPM/Key, and cover art (Apple Music HD for licensed/custom tracks + `dropmixin.com` Wiki art for Harmonix/FX cards).
- **6 UI Themes &amp; 10 App Icons:** Starts on **Classic DropMix**, with live switching to **OpenMix Neo**, **Material 3 Expressive** (live Material You palette on Android), **HyperDeck OS**, **Solar Flare**, and **Vaporwave 1984**.

---

## Apps in This Suite

### 1. OpenMix PC (`src/OpenMix.Host`)
Native Windows 10/11 desktop app (Photino WebView2 + Windows Bluetooth LE + NAudio + LAN Host):
- **True Borderless Fullscreen &amp; Live App Icons:** Toggle edge-to-edge fullscreen anytime with **`F11`**, **`Alt+Enter`**, or Settings, and switch the live Windows title-bar &amp; taskbar icon across **10 curated icons**.
- **Native PS5 DualSense &amp; Xbox Controller Engine:** Built-in Windows HID (DualSense USB &amp; Bluetooth) + XInput support with beat-synced dual-motor rumble, a circular virtual mouse dot in menus, a beat-bouncing card-colored highlight box in Freestyle &amp; Digital Cards, `L2`/`R2` filter switching &amp; analog Wild dual-slider volume mixing, `R3`/`▲` top-bar access, and `S`/`▼` Freestyle Studio toggle.
- **PC-Exclusive Modes:** **DropBeat Mode** (dual-saber rhythm mode driven by your live mix) and 1-click **OpenXR PCVR** launcher (`VR MODE`).
- **Live Recording &amp; Studio:** Record live Freestyle sets straight to uncompressed `.wav` in `Documents/OpenMix Recordings/`, with real-time BPM/Key sweeps, momentary FX pads, and vocal/bass EQ.
- **Full Ecosystem Host:** Auto-discovers on LAN (`UDP :5051`) for **Wear OS watches**, Android's **`PC REMOTE`**, 2-way Custom Card Remap Sync, and Wi-Fi browser multiplayer / wireless DJ deck via Join QR code.

### 2. OpenMix Android (`src/OpenMix.Android`)
Standalone DropMix player for Android phones, tablets, and foldables:
- **Foldable &amp; Flex Mode:** Automatically adapts between cover screen, unfolded inner display, and half-folded tabletop DJ deck with 4 live momentary FX pads and hinge-snap haptics.
- **Collection Card Art Gestures &amp; Wild Stem Console:** Swipe between cards, solo any Wild instrument (`Lead`, `Loop`, `Beat`, `Bass`), or play **`⚡ WILD TRANSITION`** stingers; while unfolded, single-tap art for immersive edge-to-edge audio playback or double-tap for silent full-screen art viewing (plus an unfolded **Edge-to-Edge Art** screensaver).
- **Live `PC REMOTE` &amp; Remap Sync:** Automatically shows **`PC REMOTE`** in Settings whenever OpenMix PC is running on the same Wi-Fi, giving instant embedded wireless control and 1-tap two-way custom card remap sync.
- **Android System Integration:** Real-time **Live Update** status-bar board battery chip (Android 16/17), live Material You wallpaper theming in **Material 3 Expressive**, 10 switchable launcher icons, direct `.wav` live recording &amp; mix export to `Downloads/OpenMix/`, and Bluetooth controller support.
- **Seamless Phone ↔ Google TV Handoff:** Hand off live audio between your phone and Google TV mid-song on the exact same beat.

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
