(() => {
  const params = new URLSearchParams(window.location.search);
  const isScreenshot = params.get("screenshot") === "1";
  const forcedReducedMotion =
    params.get("reducedMotion") === "1" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isCoarsePointer = window.matchMedia("(pointer: coarse)").matches;

  const loader = document.getElementById("stage-loader");
  const cornerHeader = document.getElementById("corner-header");
  const pages = [...document.querySelectorAll(".page")];
  const railDots = [...document.querySelectorAll(".rail-dot")];
  const mpPrev = document.getElementById("mp-prev");
  const mpNext = document.getElementById("mp-next");
  const mpLabel = document.getElementById("mp-label");
  const pageNames = ["Home", "About", "Experience", "Research", "Contact"];

  const TOTAL_PAGES = pages.length;
  let currentPage = 0;
  let lockedUntil = 0;

  // Support optional ?page=0..4 or ?p=0..1 for deterministic previews
  if (params.has("page")) {
    currentPage = Math.max(0, Math.min(TOTAL_PAGES - 1, Math.round(Number(params.get("page")) || 0)));
  } else if (params.has("p")) {
    const p = Math.max(0, Math.min(1, Number(params.get("p")) || 0));
    currentPage = Math.min(TOTAL_PAGES - 1, Math.round(p * (TOTAL_PAGES - 1)));
  }

  function applyPageState(targetIdx, instant = false) {
    const clamped = Math.max(0, Math.min(TOTAL_PAGES - 1, targetIdx));
    currentPage = clamped;

    if (instant) {
      document.documentElement.style.setProperty("--t-page", "0ms");
    }

    pages.forEach((sec, i) => {
      sec.classList.toggle("is-current", i === currentPage);
      sec.classList.toggle("is-above", i < currentPage);
      sec.classList.toggle("is-below", i > currentPage);
      sec.setAttribute("aria-hidden", i === currentPage ? "false" : "true");
    });

    railDots.forEach((dot, i) => {
      dot.classList.toggle("is-current", i === currentPage);
      dot.setAttribute("aria-current", i === currentPage ? "page" : "false");
    });

    // Update mobile pager label & buttons
    if (mpLabel) mpLabel.textContent = `${currentPage + 1} / ${TOTAL_PAGES} · ${pageNames[currentPage]}`;
    if (mpPrev) mpPrev.disabled = currentPage === 0;
    if (mpNext) mpNext.disabled = currentPage === TOTAL_PAGES - 1;

    // Reset newly entered page's inner scroll cleanly to top
    const innerScroll = pages[currentPage].querySelector(".spread-layout, .academic-layout, .research-layout");
    if (innerScroll) innerScroll.scrollTop = 0;

    // Corner header strictly hidden on Opening Page 0
    const showHeader = currentPage > 0;
    cornerHeader.classList.toggle("is-visible", showHeader);
    if (showHeader) cornerHeader.removeAttribute("inert");
    else cornerHeader.setAttribute("inert", "");

    if (instant) {
      requestAnimationFrame(() => {
        document.documentElement.style.removeProperty("--t-page");
      });
    }
  }

  function goToPage(targetIdx) {
    const clamped = Math.max(0, Math.min(TOTAL_PAGES - 1, targetIdx));
    if (clamped === currentPage) return;
    lockedUntil = performance.now() + (forcedReducedMotion ? 120 : 820);
    applyPageState(clamped);
  }

  if (mpPrev) mpPrev.addEventListener("click", () => goToPage(currentPage - 1));
  if (mpNext) mpNext.addEventListener("click", () => goToPage(currentPage + 1));

  // Helper: find scrollable inner container on the current active page (if any)
  function getScrollableAncestor(target) {
    let el = target instanceof Element ? target : null;
    const activePage = pages[currentPage];
    while (el && el !== activePage && el !== document.body) {
      const style = window.getComputedStyle(el);
      const canY = (style.overflowY === "auto" || style.overflowY === "scroll") && el.scrollHeight > el.clientHeight + 4;
      if (canY) return el;
      el = el.parentElement;
    }
    return null;
  }

  function isAtTop(el) {
    return !el || el.scrollTop <= 2;
  }
  function isAtBottom(el) {
    return !el || el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
  }

  // ================================================================
  // DESKTOP WHEEL / TRACKPAD ENGINE (INERTIA-PROOF + INNER-SCROLL SAFE)
  // ================================================================
  let gestureConsumed = false;
  let lastWheelAt = 0;
  let prevAbsY = 0;
  let lastDir = 0;
  let wheelAccum = 0;
  let boundaryCooldownUntil = 0;

  window.addEventListener("wheel", (e) => {
    if (document.querySelector("dialog[open]")) return;

    // Ignore predominantly horizontal trackpad swipes
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.15) return;

    const now = performance.now();
    const dy = e.deltaY;
    const absY = Math.abs(dy);
    const dir = dy > 0 ? 1 : dy < 0 ? -1 : 0;
    if (dir === 0) return;

    // If inside a scrollable content box that still has room in this direction, let it scroll natively!
    const scroller = getScrollableAncestor(e.target);
    if (scroller) {
      const hasRoom = (dir > 0 && !isAtBottom(scroller)) || (dir < 0 && !isAtTop(scroller));
      if (hasRoom) {
        gestureConsumed = false;
        wheelAccum = 0;
        boundaryCooldownUntil = now + 260;
        lastWheelAt = now;
        prevAbsY = absY;
        lastDir = dir;
        return;
      }
      // Just arrived at the scroll boundary during the same swipe -> absorb tail before allowing page flip
      if (now < boundaryCooldownUntil) {
        e.preventDefault();
        lastWheelAt = now;
        prevAbsY = absY;
        return;
      }
    }

    e.preventDefault();

    const gap = now - lastWheelAt;
    lastWheelAt = now;

    // Detect whether a brand-new intentional gesture started after a pause, reversal, or sharp fresh flick
    const isPause = gap > 145;
    const isReversal = lastDir !== 0 && dir !== lastDir;
    const isFreshAccel = now >= lockedUntil && gap > 24 && absY > prevAbsY * 1.65 && absY >= 24;

    if (isPause || isReversal || isFreshAccel) {
      gestureConsumed = false;
      wheelAccum = 0;
    }

    prevAbsY = absY;
    lastDir = dir;

    if (gestureConsumed || now < lockedUntil) return;

    wheelAccum += dy;
    if (Math.abs(wheelAccum) >= 34) {
      gestureConsumed = true;
      wheelAccum = 0;
      goToPage(currentPage + dir);
    }
  }, { passive: false });

  // ================================================================
  // MOBILE TOUCH ENGINE (BOUNDARY-LOCKED, ZERO ACCIDENTAL CONTENT FLIPS)
  // ================================================================
  let touchStartX = null;
  let touchStartY = null;
  let touchStartTime = 0;
  let touchScroller = null;
  let touchStartedAtTop = true;
  let touchStartedAtBottom = true;
  let touchMovedInner = false;
  let touchStartScrollTop = 0;

  window.addEventListener("touchstart", (e) => {
    if (document.querySelector("dialog[open]") || e.touches.length !== 1) {
      touchStartY = null;
      return;
    }
    const t = e.touches[0];
    // Never hijack taps/drags inside interactive controls or horizontal strips
    if (t.target instanceof Element && t.target.closest("button, a, .mobile-pager, .lightbox-strip")) {
      touchStartY = null;
      return;
    }
    touchStartX = t.clientX;
    touchStartY = t.clientY;
    touchStartTime = performance.now();
    touchScroller = getScrollableAncestor(t.target);
    touchStartScrollTop = touchScroller ? touchScroller.scrollTop : 0;
    touchStartedAtTop = isAtTop(touchScroller);
    touchStartedAtBottom = isAtBottom(touchScroller);
    touchMovedInner = false;
  }, { passive: true });

  window.addEventListener("touchmove", () => {
    if (touchScroller && Math.abs(touchScroller.scrollTop - touchStartScrollTop) > 2) {
      touchMovedInner = true;
    }
  }, { passive: true });

  window.addEventListener("touchend", (e) => {
    if (touchStartY === null || document.querySelector("dialog[open]")) return;
    const t = e.changedTouches[0];
    const dx = touchStartX - t.clientX;
    const dy = touchStartY - t.clientY;
    const elapsed = performance.now() - touchStartTime;
    const scroller = touchScroller;
    const movedInner = touchMovedInner || (scroller && Math.abs(scroller.scrollTop - touchStartScrollTop) > 2);
    touchStartX = null;
    touchStartY = null;
    touchScroller = null;

    // If the user scrolled inner content at all during this touch, NEVER flip pages!
    if (movedInner) return;

    // Require a deliberate, clearly vertical swipe (not a casual tap or diagonal graze)
    const absY = Math.abs(dy);
    const absX = Math.abs(dx);
    if (absY < 76 || absY < absX * 1.55 || elapsed > 650) return;
    if (performance.now() < lockedUntil) return;

    const dir = dy > 0 ? 1 : -1;
    // For scrollable pages, ONLY flip when the gesture STARTED and ENDED right at that edge
    if (scroller) {
      if (dir > 0 && !(touchStartedAtBottom && isAtBottom(scroller))) return;
      if (dir < 0 && !(touchStartedAtTop && isAtTop(scroller))) return;
    }

    goToPage(currentPage + dir);
  }, { passive: true });

  // Keyboard navigation
  window.addEventListener("keydown", (e) => {
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "ArrowDown" || e.key === "PageDown" || e.key === " ") {
      e.preventDefault();
      if (performance.now() >= lockedUntil) goToPage(currentPage + 1);
    } else if (e.key === "ArrowUp" || e.key === "PageUp") {
      e.preventDefault();
      if (performance.now() >= lockedUntil) goToPage(currentPage - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      goToPage(0);
    } else if (e.key === "End") {
      e.preventDefault();
      goToPage(TOTAL_PAGES - 1);
    }
  });

  // Rail dots & jump buttons
  document.querySelectorAll("[data-goto]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      goToPage(Number(btn.dataset.goto) || 0);
    });
  });

  // ================================================================
  // ULTRA-LIGHTWEIGHT 120FPS POINTER PARALLAX (ACTIVE PAGE ONLY!)
  // ================================================================
  let targetPx = 0;
  let targetPy = 0;
  let curPx = 0;
  let curPy = 0;
  let ptrRaf = null;

  function stepPointer() {
    ptrRaf = null;
    const dx = targetPx - curPx;
    const dy = targetPy - curPy;
    curPx += dx * 0.1;
    curPy += dy * 0.1;
    const activePlane = pages[currentPage].querySelector(".multiplane");
    if (activePlane) {
      activePlane.style.setProperty("--px", curPx.toFixed(4));
      activePlane.style.setProperty("--py", curPy.toFixed(4));
    }
    if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) {
      ptrRaf = requestAnimationFrame(stepPointer);
    }
  }

  if (!isCoarsePointer && !forcedReducedMotion && !isScreenshot) {
    window.addEventListener("pointermove", (e) => {
      targetPx = (e.clientX / window.innerWidth - 0.5) * 2;
      targetPy = (e.clientY / window.innerHeight - 0.5) * 2;
      if (ptrRaf === null) ptrRaf = requestAnimationFrame(stepPointer);
    }, { passive: true });
  }

  // ================================================================
  // COMPACT ZERO-CROP 4-PHOTO GALLERY + 14-PHOTO LIGHTBOX
  // ================================================================
  const photos = [
    { src: "./assets/gallery/photo-09.webp", alt: "Sunlit portrait in cream hat", w: 694, h: 1040 },
    { src: "./assets/gallery/photo-03.webp", alt: "By the cherry blossom window", w: 1040, h: 694 },
    { src: "./assets/gallery/photo-06.webp", alt: "Framed in sunlit yellow flowers", w: 694, h: 1040 },
    { src: "./assets/gallery/photo-13.webp", alt: "Golden hour by the sea", w: 694, h: 1040 },
    { src: "./assets/gallery/photo-07.webp", alt: "White dress in sunlit garden", w: 586, h: 1040 },
    { src: "./assets/gallery/photo-14.webp", alt: "Seaside breeze horizon", w: 1040, h: 694 },
    { src: "./assets/gallery/photo-05.webp", alt: "Under purple wisteria blossoms", w: 780, h: 1040 },
    { src: "./assets/gallery/photo-12.webp", alt: "Wisteria spring afternoon", w: 780, h: 1040 },
    { src: "./assets/gallery/photo-02.webp", alt: "Sunlit campus portrait", w: 694, h: 1040 },
    { src: "./assets/gallery/photo-10.webp", alt: "Riverside sunlit smile", w: 1040, h: 694 },
    { src: "./assets/gallery/photo-04.webp", alt: "Among green campus trees", w: 781, h: 1040 },
    { src: "./assets/gallery/photo-01.webp", alt: "Winter afternoon walk", w: 694, h: 1040 },
    { src: "./assets/gallery/photo-11.webp", alt: "Cozy cafe noodles moment", w: 780, h: 1040 },
    { src: "./assets/gallery/photo-08.webp", alt: "Snowy winter day", w: 1040, h: 694 },
    { src: "./assets/gallery/photo-15.webp", alt: "Sunlit woods with Fujifilm camera", w: 1024, h: 682 },
  ];

  // 15 unique photos across 4 spreads: ZERO repeated photos & ZERO same-shoot photos on the same page
  const spreads = [
    [0, 14, 2, 6],  // Spread 1 (4): cream hat + backlit Fujifilm woods + yellow flowers + wisteria 1
    [4, 5, 10, 12], // Spread 2 (4): white dress + seaside wide + green trees + cafe noodles
    [3, 9, 7, 11],  // Spread 3 (4): seaside portrait + riverside wide + wisteria 2 + winter walk
    [8, 1, 13],     // Spread 4 (3): sunlit campus portrait + cherry window + snowy winter wide
  ];

  let spreadIdx = 0;
  const collageCanvas = document.getElementById("collage-grid");
  const collageSlots = [...document.querySelectorAll(".collage-slot")];
  const collageStatus = document.getElementById("collage-status");

  function renderSpread(idx) {
    spreadIdx = (idx + spreads.length) % spreads.length;
    const indices = spreads[spreadIdx];
    collageCanvas.classList.toggle("is-triptych", indices.length === 3);
    collageSlots.forEach((slotBtn, i) => {
      if (i >= indices.length) {
        slotBtn.hidden = true;
        return;
      }
      slotBtn.hidden = false;
      const pIdx = indices[i];
      const item = photos[pIdx];
      const img = slotBtn.querySelector("img");
      img.src = item.src;
      img.alt = item.alt;
      img.width = item.w;
      img.height = item.h;
      slotBtn.dataset.photoIndex = String(pIdx);
      slotBtn.setAttribute("aria-label", `Enlarge photo: ${item.alt}`);
    });
    collageStatus.textContent = `${spreadIdx + 1} / ${spreads.length}`;
  }

  renderSpread(0);
  document.getElementById("collage-prev").addEventListener("click", () => renderSpread(spreadIdx - 1));
  document.getElementById("collage-next").addEventListener("click", () => renderSpread(spreadIdx + 1));

  // Lightbox
  const lightbox = document.getElementById("lightbox-dialog");
  const lbImg = document.getElementById("lb-img");
  const lbCount = document.getElementById("lightbox-count");
  const lbStrip = document.getElementById("lb-strip");
  let lbIdx = 0;

  photos.forEach((item, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "strip-thumb";
    btn.setAttribute("aria-label", `Photo ${i + 1}: ${item.alt}`);
    const im = document.createElement("img");
    im.src = item.src;
    im.alt = "";
    im.loading = "lazy";
    btn.append(im);
    btn.addEventListener("click", () => setLightboxPhoto(i));
    lbStrip.append(btn);
  });

  function setLightboxPhoto(i) {
    lbIdx = (i + photos.length) % photos.length;
    const item = photos[lbIdx];
    lbImg.src = item.src;
    lbImg.alt = item.alt;
    lbCount.textContent = `Photo ${lbIdx + 1} of ${photos.length} · ${item.alt}`;
    [...lbStrip.children].forEach((el, idx) => {
      el.classList.toggle("is-current", idx === lbIdx);
      if (idx === lbIdx) el.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    });
  }

  function openLightbox(i = 0) {
    setLightboxPhoto(i);
    lightbox.showModal();
  }

  collageSlots.forEach((slotBtn) => {
    slotBtn.addEventListener("click", () => openLightbox(Number(slotBtn.dataset.photoIndex) || 0));
  });
  const openLightboxBtn = document.getElementById("open-lightbox-btn");
  if (openLightboxBtn) openLightboxBtn.addEventListener("click", () => openLightbox(0));
  document.getElementById("lb-prev").addEventListener("click", () => setLightboxPhoto(lbIdx - 1));
  document.getElementById("lb-next").addEventListener("click", () => setLightboxPhoto(lbIdx + 1));
  lightbox.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") setLightboxPhoto(lbIdx - 1);
    else if (e.key === "ArrowRight") setLightboxPhoto(lbIdx + 1);
  });

  // Full CV & Paper Zoom dialogs
  const cvDialog = document.getElementById("cv-dialog");
  document.getElementById("open-cv-btn").addEventListener("click", () => cvDialog.showModal());
  document.querySelectorAll("[data-open-cv]").forEach((btn) => btn.addEventListener("click", () => cvDialog.showModal()));

  const figurePreview = document.getElementById("figure-preview");
  const figurePreviewImage = document.getElementById("figure-preview-image");
  document.querySelectorAll("[data-zoom-src]").forEach((btn) => {
    btn.addEventListener("click", () => {
      figurePreviewImage.src = btn.dataset.zoomSrc;
      figurePreviewImage.alt = btn.dataset.zoomAlt || "";
      figurePreview.showModal();
    });
  });

  // Hyacinth & spring blossom petals
  const petalShades = [
    ["#d7e8fb", "#8eb4e4"],
    ["#e3d7f8", "#ae92df"],
    ["#f8d5e1", "#df96b0"],
  ];
  function burstPetals(cx, cy, count = 14) {
    if (forcedReducedMotion || isScreenshot) return;
    for (let i = 0; i < count; i++) {
      const petal = document.createElement("span");
      const size = 6 + Math.random() * 6;
      const [light, deep] = petalShades[i % petalShades.length];
      petal.className = "petal";
      petal.style.cssText =
        `width:${size}px;height:${size * 1.25}px;` +
        `left:${cx + (Math.random() - 0.5) * 90}px;top:${cy + (Math.random() - 0.5) * 30}px;` +
        `--petal-light:${light};--petal-deep:${deep}`;
      document.body.append(petal);
      const drift = (Math.random() - 0.5) * 120;
      const fall = 110 + Math.random() * 110;
      const spin = (Math.random() - 0.5) * 540;
      petal.animate(
        [
          { transform: "translate(0, 0) rotate(0deg)", opacity: 0 },
          { opacity: 0.94, offset: 0.14 },
          { transform: `translate(${drift * 0.6}px, ${fall * 0.55}px) rotate(${spin * 0.6}deg)`, opacity: 0.86, offset: 0.6 },
          { transform: `translate(${drift}px, ${fall}px) rotate(${spin}deg)`, opacity: 0 },
        ],
        { duration: 1650 + Math.random() * 900, delay: i * 40, easing: "cubic-bezier(.35, .1, .6, 1)", fill: "both" }
      ).finished.then(() => petal.remove());
    }
  }
  const scatterBtn = document.getElementById("scatter-petals-btn");
  if (scatterBtn) {
    scatterBtn.addEventListener("click", () => {
      const r = scatterBtn.getBoundingClientRect();
      burstPetals(r.left + r.width * 0.5, r.top, 14);
    });
  }

  // Meadow Goose & Teddy Bear interactions
  const pond = document.getElementById("pond-scene");
  const gooseThought = document.getElementById("goose-thought");
  const bearSpeech = document.getElementById("bear-speech");
  document.getElementById("pond-bird").addEventListener("click", () => {
    pond.classList.toggle("is-across");
    gooseThought.hidden = false;
  });
  document.querySelectorAll("[data-bear-message]").forEach((btn) => {
    btn.addEventListener("click", () => {
      bearSpeech.textContent = btn.dataset.bearMessage;
      bearSpeech.hidden = false;
    });
  });

  // Boot & warm-decode all 5 1080p Disney scenes for instant 120fps transitions!
  function waitForBeat0() {
    const imgs = [...document.querySelectorAll("img[data-beat0='1']")];
    return Promise.all(
      imgs.map(
        (img) =>
          new Promise((resolve) => {
            if (img.complete && img.naturalWidth > 0) return resolve();
            const done = () => resolve();
            img.addEventListener("load", done, { once: true });
            img.addEventListener("error", done, { once: true });
            setTimeout(done, 4000);
          })
      )
    );
  }

  async function boot() {
    if (isScreenshot) loader.style.display = "none";
    applyPageState(currentPage, true);
    await Promise.all([waitForBeat0(), document.fonts ? document.fonts.ready : Promise.resolve()]);
    loader.classList.add("is-ready");

    // Pre-decode all other pages in background so every transition runs at 120fps zero-stutter
    document.querySelectorAll(".page img").forEach((im) => {
      if (im.decode) im.decode().catch(() => {});
    });

    if (isScreenshot) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          document.body.id = "screenshot-ready";
        });
      });
    }
  }

  boot();
})();
