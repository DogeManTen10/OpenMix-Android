(() => {
  // Default GitHub repo slug (auto-detects your real username/repo once published on GitHub Pages!)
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
      title: "Pure Circular Always-On Card Display",
      desc: "Ultra-dim OLED card art of your most recently played DropMix card with stem-colored bezel ring, clock, and live BPM."
    },
    {
      id: "bezel",
      label: "Volume Bezel",
      img: "assets/watch-live-bezel.png",
      title: "Live Volume-Gauge Bezel Ring",
      desc: "See each stem's volume balance right on the outer ring even when resting in AOD. Spin the watch crown to glide across every active card on the board."
    },
    {
      id: "details",
      label: "Card Details",
      img: "assets/watch-card-details.png",
      title: "Single-Tap Card Info Sheet",
      desc: "Tap the card art once to inspect the illustrator, song artist, BPM, key, genre, release year, pack, and Play on Board button."
    },
    {
      id: "mixes",
      label: "Saved Mixes",
      img: "assets/watch-saved-mixes.png",
      title: "Offline Saved Mixes Browser",
      desc: "Open the watch app with no phone connected to browse your synced Saved Mixes — or launch any mix directly onto your phone when connected."
    },
    {
      id: "collection",
      label: "Collection",
      img: "assets/watch-collection.png",
      title: "All 440 Cards & 30 Packs Offline",
      desc: "Every card thumbnail is cached locally on the watch for instant offline browsing, with quick W / Y / R / B / G stem-color filters."
    },
    {
      id: "fullscreen",
      label: "Full-Screen Art",
      img: "assets/watch-fullscreen-art.png",
      title: "Edge-to-Edge Expanded Card Art",
      desc: "Tap any card art thumbnail in Collection or Card Details to fill the entire circular watch screen. Spin the crown or swipe to flip through the pack."
    },
    {
      id: "chip",
      label: "Clock-Screen Chip",
      img: "assets/watch-clock-chip.png",
      title: "Live Clock-Screen Song Notification",
      desc: "Wear OS 6 Promoted Ongoing indicator shows the last played song right on your watch face while OpenMix is open, and auto-clears the moment your phone disconnects."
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

  // Copy ADB snippet button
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
