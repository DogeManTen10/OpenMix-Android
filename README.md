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
Native Windows 10/11 desktop app (Photino WebView2 + BLE Board + NAudio + LAN Host):
- **True Borderless Fullscreen:** Toggle edge-to-edge fullscreen anytime with **`F11`**, **`Alt+Enter`**, or Settings, plus live Windows taskbar/titlebar icon switching.
- **Native PS5 DualSense &amp; Xbox Controller Support:** Built-in Windows HID (DualSense USB &amp; Bluetooth) + XInput engine with beat-synced dual-motor rumble, a circular mouse dot in menus, a beat-bouncing card-colored highlight box in Freestyle &amp; Digital Cards, `L2`/`R2` filter switching &amp; Wild dual-slider volume mixing, and `S` / `▼` Freestyle Studio toggle.
- **PC-Exclusive Modes:** **DropBeat Mode** (dual-saber rhythm mode) and 1-click **OpenXR PCVR** launcher (`VR MODE`).
- **Full Ecosystem Host:** Auto-discovers on LAN (`UDP :5051`) for Wear OS watches, Android **PC Remote**, and Wi-Fi browser multiplayer / wireless DJ deck.

### 2. OpenMix Android (`src/OpenMix.Android`)
Standalone DropMix app for Android phones, tablets, and foldables:
- **Foldable &amp; Flex Mode:** Adapts automatically between cover screen, unfolded display (with edge-to-edge card art &amp; screensaver), and half-folded tabletop DJ deck.
- **Live `PC REMOTE` Setting:** Automatically appears in Mobile Settings whenever OpenMix PC is running on the same Wi-Fi, opening a built-in wireless remote and 1-tap remap sync.
- **Phone ↔ Google TV Audio Handoff:** Switch live audio between phone and Google TV mid-mix on the exact same beat, plus Android Live Update board battery chip.

### 3. OpenMix Wear (`src/OpenMix.Wear`)
Native gesture-driven circular AMOLED companion for Wear OS 3–6:
- **Auto-Discovers PC, Phone &amp; Google TV** over Wi-Fi with 1-tap host switching.
- **Always-On Card View &amp; Split Wild Faders:** Swipe left/right to cycle slots, swipe up/down (left or right half on Wild cards) for live volume, double-tap to mute, triple-tap to solo, shake for DropMix transition, or long-press for the Quick DJ Menu.
- **Offline Collection &amp; Mixes:** Caches all 440 cards and saved mixes directly on the watch.

### 4. OpenMix Google TV (`src/OpenMix.TV`)
Hybrid **Standalone + Phone Companion** living-room app for Google TV &amp; Android TV:
- Runs standalone with a BLE board or beat-locked with OpenMix Android.
- **Subwoofer Bass DSP (`0` to `+12 dB`)**, real 30 fps per-stem VU meters, 4-style 4K Visualizer, full D-Pad controls, and overscan/UI size tuning.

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
