(() => {
  // Default GitHub repo slug (auto-detects your real username/repo once published on GitHub Pages)
  const DEFAULT_REPO = "DogeManTen10/OpenMix-Android";

  function detectRepoSlug() {
    const host = window.location.hostname || "";
    const parts = (window.location.pathname || "/").split("/").filter(Boolean);
    if (host.endsWith(".github.io")) {
      const owner = host.slice(0, -".github.io".length);
      const repo = parts[0] || "OpenMix-Android";
      return `${owner}/${repo}`;
    }
    return DEFAULT_REPO;
  }

  const repo = detectRepoSlug();
  const repoUrl = `https://github.com/${repo}`;

  document.querySelectorAll("[data-repo-link]").forEach(a => {
    a.setAttribute("href", repoUrl);
  });

  // Feature category tabs
  const tabBtns = document.querySelectorAll(".tab-btn");
  const tabPanels = document.querySelectorAll(".tab-panel");
  tabBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-tab");
      tabBtns.forEach(b => b.classList.toggle("active", b === btn));
      tabPanels.forEach(p => p.classList.toggle("active", p.id === `tab-${target}`));
    });
  });

  // Interactive Windows PC (OpenMix.Host) preview gallery
  const pcScreens = [
    {
      label: "Freestyle",
      img: "assets/pc-classic-freestyle.jpg",
      title: "PC — Classic Freestyle 5-Slot Stage",
      desc: "Native Photino WebView2 desktop host with 2K HD card artwork, real-time NAudio stem mixing, Windows BLE board support, live lyrics, and Auto-DJ."
    },
    {
      label: "Wild Stems",
      img: "assets/pc-classic-wild-stems.jpg",
      title: "PC — Split Wild Card Stem Mixer & Studio",
      desc: "Mix both stems on dual-color Wild slots independently, tweak BPM & Circle-of-Fifths Key (Major/Minor), or fire momentary DSP FX and Smart Mix."
    },
    {
      label: "Visualizer",
      img: "assets/pc-classic-visualizer.jpg",
      title: "PC — Fullscreen Visualizer & Live Lyrics",
      desc: "Full-screen ambient visualizer with crisp 2K HD artwork, synced real-time lyrics, and PS5 DualSense / Xbox controller navigation."
    },
    {
      label: "Collection",
      img: "assets/pc-classic-collection.jpg",
      title: "PC — 2K HD Collection & Custom Packs",
      desc: "Alphabetized Season 1/2, Baffler, Promo, and Custom Cards (OM) sections with crisp 2048px pack icons and 1-click Card Remapper."
    },
    {
      label: "Settings",
      img: "assets/pc-classic-settings.jpg",
      title: "PC — Swipe-Paginated Settings & Hardware Diagnostics",
      desc: "Configure Double Board Mode, BLE diagnostics & LED dimmer, Classic vs Material 3 themes, Discord RPC, and private Wi-Fi updater hosting."
    }
  ];

  const pcImg = document.getElementById("pc-preview-img");
  const pcTitle = document.getElementById("pc-preview-title");
  const pcDesc = document.getElementById("pc-preview-desc");
  const pcPillsWrap = document.getElementById("pc-pills");

  function selectPcScreen(idx) {
    const item = pcScreens[idx] || pcScreens[0];
    if (pcImg) {
      pcImg.style.opacity = "0.25";
      setTimeout(() => {
        pcImg.src = item.img;
        pcImg.alt = item.title;
        pcImg.style.opacity = "1";
      }, 90);
    }
    if (pcTitle) pcTitle.textContent = item.title;
    if (pcDesc) pcDesc.textContent = item.desc;
    pcPillsWrap?.querySelectorAll(".watch-pill").forEach((el, i) => {
      el.classList.toggle("active", i === idx);
    });
  }

  if (pcPillsWrap) {
    pcScreens.forEach((s, idx) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "watch-pill" + (idx === 0 ? " active" : "");
      b.textContent = s.label;
      b.addEventListener("click", () => selectPcScreen(idx));
      pcPillsWrap.appendChild(b);
    });
  }

  // Interactive Pixel Fold (Folded & Unfolded) preview gallery
  const phoneScreens = [
    {
      label: "Folded · Main Menu",
      img: "assets/phone-folded-home.jpg",
      unfolded: false,
      title: "Folded — Main Menu Hub",
      desc: "Clean landscape home screen for Cards (Collection), Play, and Saved Mixes with neon board slot borders peeking below and 2K HD art bundled."
    },
    {
      label: "Folded · Collection",
      img: "assets/phone-folded-collection.jpg",
      unfolded: false,
      title: "Folded — 2K HD Rainbow Collection",
      desc: "Browse alphabetized Season 1, Season 2, Baffler, Promo, and Custom Cards (OM) packs with crisp 2K pack icons and HD card artwork."
    },
    {
      label: "Folded · Mixes",
      img: "assets/phone-folded-mixes.jpg",
      unfolded: false,
      title: "Folded — Synced Saved Mixes",
      desc: "View every saved Freestyle mix with full 5-card HD art strips, 2-way PC ↔ Phone sync tags (· FROM PC / · FROM PHONE), and direct export."
    },
    {
      label: "Folded · Freestyle",
      img: "assets/phone-folded-freestyle.jpg",
      unfolded: false,
      title: "Folded — Live 5-Card Freestyle",
      desc: "Locked 20:9 landscape layout with pulsing VU level bars, live BPM/Key studio, Digital Cards picker, and background Auto-DJ."
    },
    {
      label: "Folded · Modes",
      img: "assets/phone-folded-modes.jpg",
      unfolded: false,
      title: "Folded — Classic 4 Modes + Double Board",
      desc: "Play Freestyle, Clash (Versus), Party, and Puzzle locally or with a physical board — plus Double Board Mode with 2-step BLE pairing."
    },
    {
      label: "Unfolded · Main Menu",
      img: "assets/phone-unfolded-home.jpg",
      unfolded: true,
      title: "Unfolded — Main Menu Hub",
      desc: "Expands naturally across the inner foldable screen with spacious Cards, Play, and Mixes controls above the full 5-slot board."
    },
    {
      label: "Unfolded · Collection",
      img: "assets/phone-unfolded-collection.jpg",
      unfolded: true,
      title: "Unfolded — Full Grid Collection",
      desc: "See 9+ 2K pack icons at once on the unfolded display, including Custom Collection Packs and instant tap-to-inspect HD art."
    },
    {
      label: "Unfolded · Mixes",
      img: "assets/phone-unfolded-mixes.jpg",
      unfolded: true,
      title: "Unfolded — Saved Mixes Showcase",
      desc: "Scroll effortlessly through your synced mix library with oversized 5-card HD album art rows."
    },
    {
      label: "Unfolded · Freestyle",
      img: "assets/phone-unfolded-freestyle.jpg",
      unfolded: true,
      title: "Unfolded — Oversized 5-Card Freestyle & Visualizer",
      desc: "Tall square HD card art, full-height VU meters, and the unlocked Visualizer Screensaver & Edge-to-Edge Art mode for unfolded foldables."
    }
  ];

  const phoneBezel = document.getElementById("phone-preview-bezel");
  const phoneImg = document.getElementById("phone-preview-img");
  const phoneTitle = document.getElementById("phone-preview-title");
  const phoneDesc = document.getElementById("phone-preview-desc");
  const phonePillsWrap = document.getElementById("phone-pills");

  function selectPhoneScreen(idx) {
    const item = phoneScreens[idx] || phoneScreens[0];
    if (phoneBezel) phoneBezel.classList.toggle("is-unfolded", !!item.unfolded);
    if (phoneImg) {
      phoneImg.style.opacity = "0.25";
      setTimeout(() => {
        phoneImg.src = item.img;
        phoneImg.alt = item.title;
        phoneImg.style.opacity = "1";
      }, 90);
    }
    if (phoneTitle) phoneTitle.textContent = item.title;
    if (phoneDesc) phoneDesc.textContent = item.desc;
    phonePillsWrap?.querySelectorAll(".watch-pill").forEach((el, i) => {
      el.classList.toggle("active", i === idx);
    });
  }

  if (phonePillsWrap) {
    phoneScreens.forEach((s, idx) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "watch-pill" + (idx === 0 ? " active" : "");
      b.textContent = s.label;
      b.addEventListener("click", () => selectPhoneScreen(idx));
      phonePillsWrap.appendChild(b);
    });
  }

  // Interactive Pixel Watch 4 preview gallery
  const watchScreens = [
    {
      id: "wild-fader",
      label: "Split Wild Fader",
      img: "assets/watch-wild-fader.png",
      title: "Half-and-Half Wild Card Volume Control",
      desc: "Swipe down or up on the left half for the left instrument (LEAD) and on the right half for the right instrument (LOOP), with haptic snaps at 0 dB and MUTE."
    },
    {
      id: "aod",
      label: "Live AOD",
      img: "assets/watch-aod.png",
      title: "Pure Circular Always-On HD Display",
      desc: "Ultra-dim OLED 800×800 HD card art of your most recently played card with stem-colored bezel ring, clock, and live BPM."
    },
    {
      id: "bezel",
      label: "Volume Bezel",
      img: "assets/watch-live-bezel.png",
      title: "Live Volume-Gauge Bezel Ring",
      desc: "See each stem's volume balance right on the outer ring even in AOD. Spin the watch crown to glide across every active card on the board."
    },
    {
      id: "details",
      label: "Card Details",
      img: "assets/watch-card-details.png",
      title: "Single-Tap HD Card Info Sheet",
      desc: "Tap the card art once to inspect HD artwork, illustrator, song artist, BPM, key, genre, release year, pack, and Play on Board."
    },
    {
      id: "mixes",
      label: "Saved Mixes",
      img: "assets/watch-saved-mixes.png",
      title: "Offline Saved Mixes Browser",
      desc: "Browse your synced Saved Mixes completely offline — or launch any mix directly onto your connected PC, Phone, or Google TV."
    },
    {
      id: "collection",
      label: "Collection",
      img: "assets/watch-collection.png",
      title: "All 440 HD Cards & 30 Packs Offline",
      desc: "Every HD card artwork is cached locally on the watch for instant offline browsing, alongside the built-in Wi-Fi Check for Updates tool."
    },
    {
      id: "fullscreen",
      label: "Full-Screen Art",
      img: "assets/watch-fullscreen-art.png",
      title: "Edge-to-Edge Expanded HD Art",
      desc: "Tap any card art in Collection or Card Details to fill the entire circular watch screen. Spin the crown or swipe to flip through the pack."
    },
    {
      id: "chip",
      label: "Clock-Screen Chip",
      img: "assets/watch-clock-chip.png",
      title: "Live Clock-Screen Song Notification",
      desc: "Wear OS 6 Promoted Ongoing indicator shows the last played song and HD card art right on your watch face while connected."
    }
  ];

  const watchImg = document.getElementById("watch-preview-img");
  const watchTitle = document.getElementById("watch-preview-title");
  const watchDesc = document.getElementById("watch-preview-desc");
  const watchPillsWrap = document.getElementById("watch-pills");

  function selectWatchScreen(idx) {
    const item = watchScreens[idx] || watchScreens[0];
    if (watchImg) {
      watchImg.style.opacity = "0.25";
      setTimeout(() => {
        watchImg.src = item.img;
        watchImg.alt = item.title;
        watchImg.style.opacity = "1";
      }, 95);
    }
    if (watchTitle) watchTitle.textContent = item.title;
    if (watchDesc) watchDesc.textContent = item.desc;
    watchPillsWrap?.querySelectorAll(".watch-pill").forEach((el, i) => {
      el.classList.toggle("active", i === idx);
    });
  }

  if (watchPillsWrap) {
    watchScreens.forEach((s, idx) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "watch-pill" + (idx === 0 ? " active" : "");
      b.textContent = s.label;
      b.addEventListener("click", () => selectWatchScreen(idx));
      watchPillsWrap.appendChild(b);
    });
  }

  // Copy build commands button
  const copyBtn = document.getElementById("copy-adb-btn");
  const adbCode = document.getElementById("adb-snippet");
  if (copyBtn && adbCode) {
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(adbCode.textContent.trim());
        const prev = copyBtn.textContent;
        copyBtn.textContent = "Copied!";
        setTimeout(() => (copyBtn.textContent = prev), 1600);
      } catch {}
    });
  }
})();
