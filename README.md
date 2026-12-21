<div align="center">
  <img src="docs/assets/icon-default.png" alt="OpenMix" width="100" />
  <h1>OpenMix for Android, Foldables &amp; Wear OS</h1>
  <p><strong>An unofficial, 100% local fan suite that brings physical DropMix boards and cards back to life on Android, Foldables, Wear OS watches — and soon Google TV.</strong></p>

  <p>
    <img src="https://img.shields.io/badge/Platform-Android%20%7C%20Foldables%20%7C%20Wear%20OS-00BFF3?style=for-the-badge" alt="Platforms" />
    <img src="https://img.shields.io/badge/.NET-9.0%20Android-A855F7?style=for-the-badge" alt=".NET 9 Android" />
    <img src="https://img.shields.io/badge/Google%20TV-Coming%20Soon-F43F5E?style=for-the-badge" alt="Google TV Coming Soon" />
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
- **Personalization** — 16 switchable app icons, Material You / custom background theming, adjustable Freestyle card box sizing, and direct mix export to your phone's `Downloads` folder.
- **Clasic DropMix Mode** - Should remove all new gamemodes (On TV app aswell)

### 2. OpenMix Wear (`src/OpenMix.Wear`)
A 100% native, pure gesture-controlled circular AMOLED companion for Wear OS 3 / 4 / 5 / 6 watches (`armeabi-v7a` + `arm64-v8a`):
- **Zero-Config Auto-Discovery** over Wi-Fi (UDP port `5051`) plus manual IP fallback.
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

### 3. OpenMix Google TV *(Coming Next)*
A dedicated big-screen living-room TV app with 4K Freestyle & Party visuals, D-Pad navigation, QR code phone join, and Bluetooth / Wi-Fi board support.

---

## Building From Source

Requires **.NET 9 SDK** with the `android` workload (`dotnet workload install android`).

```powershell
# Build OpenMix Android (Phone & Foldable)
dotnet build src/OpenMix.Android/OpenMix.Android.csproj -c Debug

# Build OpenMix Wear (Wear OS 3/4/5/6, armeabi-v7a + arm64-v8a)
dotnet build src/OpenMix.Wear/OpenMix.Wear.csproj -c Debug
```

### Installing on Android & Wear OS via ADB

```powershell
# Install phone APK
adb install --no-incremental -r src/OpenMix.Android/bin/Debug/net9.0-android/com.DogeManTen.OpenMixAndroid-Signed.apk

# Install Wear OS APK over Wireless Debugging
adb pair <WATCH_IP>:<PAIR_PORT> <6_DIGIT_CODE>
adb connect <WATCH_IP>:<CONNECT_PORT>
adb -s <WATCH_IP>:<CONNECT_PORT> install --no-incremental -r src/OpenMix.Wear/bin/Debug/net9.0-android/com.DogeManTen.OpenMixWear-Signed.apk
adb -s <WATCH_IP>:<CONNECT_PORT> shell pm grant com.DogeManTen.OpenMixWear android.permission.POST_NOTIFICATIONS
```

---

## Credits & License

- **Original Windows OpenMix** by **[unisasquatch](https://github.com/unisasquatch/OpenMix)** — Huge credit and thanks to `unisasquatch` for building the core DropMix Bluetooth LE board protocol (`OpenMix.Board`), card database (`OpenMix.Cards`), audio mixing engine (`OpenMix.Audio`), game modes (`OpenMix.Game`), and asset importer (`OpenMix.Importer`) that made this Android & Wear OS suite possible!
- **Android, Foldable, Web Remote & Wear OS Suite** by **DogeManTen**.
- **On-device Collection Art Upscaling** powered by MIT-licensed [Anime4K](https://github.com/bloc97/Anime4K) WebGL2 shaders.
- See [`docs/BOARD.md`](docs/BOARD.md), [`docs/PROVENANCE.md`](docs/PROVENANCE.md), and [`THIRD_PARTY.md`](THIRD_PARTY.md) for technical documentation and third-party notices.
- Licensed under **GNU General Public License v3.0** — see [`LICENSE`](LICENSE).
