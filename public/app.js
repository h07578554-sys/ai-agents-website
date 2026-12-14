(() => {
  const form = document.querySelector("#consultation-form");
  const formStatus = document.querySelector("#form-status");
  const dateField = document.querySelector("#preferred-date");
  const year = document.querySelector("#current-year");
  const menuButton = document.querySelector(".menu-toggle");
  const navigation = document.querySelector("#primary-navigation");
  const canvas = document.querySelector("#sequence-canvas");
  const context = canvas?.getContext("2d", { alpha: false, desynchronized: true });
  const track = document.querySelector("#scrub-track");
  const stage = document.querySelector(".scrub-stage");
  const label = document.querySelector("#scene-label");
  const readout = document.querySelector("#frame-readout");
  const progress = document.querySelector("#cinema-progress");
  const purpose = document.querySelector("#scene-purpose");
  const loading = document.querySelector("#canvas-loading");
  const motionControls = document.querySelector(".motion-controls");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  if (year) year.textContent = String(new Date().getFullYear());

  const localDate = () => {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    return now.toISOString().slice(0, 10);
  };
  if (dateField) dateField.min = localDate();

  if (menuButton && navigation) {
    const closeMenu = () => {
      menuButton.setAttribute("aria-expanded", "false");
      menuButton.setAttribute("aria-label", "Open navigation");
      navigation.classList.remove("is-open");
    };
    menuButton.addEventListener("click", () => {
      const isOpen = menuButton.getAttribute("aria-expanded") === "true";
      menuButton.setAttribute("aria-expanded", String(!isOpen));
      menuButton.setAttribute("aria-label", isOpen ? "Open navigation" : "Close navigation");
      navigation.classList.toggle("is-open", !isOpen);
    });
    navigation.querySelectorAll("a").forEach((link) => link.addEventListener("click", closeMenu));
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeMenu(); });
    window.addEventListener("resize", () => { if (window.innerWidth > 760) closeMenu(); }, { passive: true });
  }

  if (form && formStatus) {
    const showEmailFallback = (payload) => {
      const details = [
        `Name: ${payload.name}`,
        `Email: ${payload.email}`,
        `Phone: ${payload.phone}`,
        `Business: ${payload.businessName}`,
        `Industry: ${payload.industry}`,
        `Service: ${payload.service}`,
        `Preferred date: ${payload.preferredDate}`,
        `Preferred time: ${payload.preferredTime}`,
        `What they would like to improve: ${payload.requirements || "Not provided"}`,
      ].join("\r\n");
      const emailLink = document.createElement("a");
      emailLink.href = `mailto:agenticai1635@gmail.com?subject=${encodeURIComponent("Consultation request — AI AGENTS")}&body=${encodeURIComponent(details)}`;
      emailLink.textContent = "Open an email draft to send your request";
      formStatus.replaceChildren(
        document.createTextNode("This GitHub Pages site has no request service configured, so your request has not been sent. "),
        emailLink,
      );
    };

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      formStatus.textContent = "";
      formStatus.classList.remove("is-error");
      form.classList.add("was-validated");
      if (!form.reportValidity()) return;

      const button = form.querySelector("button[type='submit']");
      const buttonText = button.querySelector("span");
      const originalText = buttonText.textContent;
      button.disabled = true;
      buttonText.textContent = "Sending request…";

      try {
        const formData = new FormData(form);
        const payload = Object.fromEntries(formData.entries());
        const response = await fetch(new URL("api/consultations", document.baseURI), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(payload),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok && response.status === 404) {
          showEmailFallback(payload);
          return;
        }
        if (!response.ok) throw new Error(result.message || "We couldn’t send that request just now.");

        form.reset();
        form.classList.remove("was-validated");
        if (dateField) dateField.min = localDate();
        formStatus.textContent = "Request received. Our team will follow up to confirm a suitable time.";
      } catch (error) {
        if (error instanceof TypeError) {
          showEmailFallback(Object.fromEntries(new FormData(form).entries()));
        } else {
          formStatus.classList.add("is-error");
          formStatus.textContent = error.message;
        }
      } finally {
        button.disabled = false;
        buttonText.textContent = originalText;
      }
    });
  }

  if (!canvas || !context || !track || !stage) return;

  const scenes = [
    { path: "frames/scene-01/frame-", frames: 251 },
    { path: "frames/scene-02/frame-", frames: 251 },
  ];
  const frameKey = (sceneIndex, frameIndex) => `${sceneIndex}:${frameIndex}`;
  const frameUrl = (sceneIndex, frameIndex) => `${scenes[sceneIndex].path}${String(frameIndex + 1).padStart(3, "0")}.jpg`;
  const decoded = new Map();
  const failed = new Set();
  const queued = new Map();
  const loadingFrames = new Set();
  const wanted = new Set();
  const lastReady = [null, null];
  let activeDownloads = 0;
  let downloadClock = 0;
  let lastUsedClock = 0;
  let maxCache = window.matchMedia("(max-width: 760px)").matches ? 15 : 27;
  let scrollFrame = 0;
  let lastProgress = 0;
  let scrollDirection = 1;
  let trackTop = 0;
  let trackHeight = 0;
  let stageHeight = 0;
  let stickyTop = 82;
  let pixelRatio = 1;
  let requestedScene = 0;
  let isVisible = false;

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  const pickTimeline = (progressValue) => {
    if (reducedMotion.matches) {
      return { mode: "still", sceneIndex: requestedScene, frameIndex: requestedScene === 0 ? 178 : 160, mix: 0 };
    }
    const firstEnd = 0.54;
    const secondStart = 0.46;
    const frameMax = scenes[0].frames - 1;
    const firstFrame = Math.round(clamp(progressValue / firstEnd, 0, 1) * frameMax);
    const secondFrame = Math.round(clamp((progressValue - secondStart) / (1 - secondStart), 0, 1) * frameMax);
    if (progressValue < secondStart) return { mode: "scene", sceneIndex: 0, frameIndex: firstFrame, mix: 0 };
    if (progressValue > firstEnd) return { mode: "scene", sceneIndex: 1, frameIndex: secondFrame, mix: 1 };
    return { mode: "handoff", firstFrame, secondFrame, mix: clamp((progressValue - secondStart) / (firstEnd - secondStart), 0, 1) };
  };

  const trimCache = () => {
    if (decoded.size <= maxCache) return;
    const remove = [...decoded.entries()]
      .filter(([key]) => !wanted.has(key))
      .sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [key] of remove) {
      if (decoded.size <= maxCache) break;
      decoded.delete(key);
    }
  };

  const drawFrame = (image, alpha = 1) => {
    if (!image || !canvas.width || !canvas.height) return;
    const width = canvas.width;
    const height = canvas.height;
    const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
    const drawWidth = image.naturalWidth * scale;
    const drawHeight = image.naturalHeight * scale;
    const x = Math.round((width - drawWidth) / 2);
    const y = Math.round((height - drawHeight) / 2);
    context.globalAlpha = alpha;
    context.drawImage(image, x, y, drawWidth, drawHeight);
    context.globalAlpha = 1;
  };

  const getFrame = (sceneIndex, frameIndex) => {
    const entry = decoded.get(frameKey(sceneIndex, frameIndex));
    if (entry) {
      entry.lastUsed = ++lastUsedClock;
      lastReady[sceneIndex] = entry.image;
      return entry.image;
    }
    let nearest = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const [key, entry] of decoded) {
      const separator = key.indexOf(":");
      if (Number(key.slice(0, separator)) !== sceneIndex) continue;
      const distance = Math.abs(Number(key.slice(separator + 1)) - frameIndex);
      if (distance < nearestDistance) {
        nearest = entry.image;
        nearestDistance = distance;
      }
    }
    if (nearest) {
      lastReady[sceneIndex] = nearest;
      return nearest;
    }
    return lastReady[sceneIndex];
  };

  const hideLoading = () => {
    loading.classList.add("is-hidden");
    loading.setAttribute("aria-hidden", "true");
  };

  const render = (progressValue) => {
    if (!context) return;
    const timeline = pickTimeline(progressValue);
    context.globalAlpha = 1;
    context.fillStyle = "#17334e";
    context.fillRect(0, 0, canvas.width, canvas.height);

    if (timeline.mode === "still") {
      const image = getFrame(timeline.sceneIndex, timeline.frameIndex);
      if (image) drawFrame(image);
      return;
    }
    if (timeline.mode === "scene") {
      const image = getFrame(timeline.sceneIndex, timeline.frameIndex);
      if (image) drawFrame(image);
      return;
    }
    const first = getFrame(0, timeline.firstFrame);
    const second = getFrame(1, timeline.secondFrame);
    if (first) drawFrame(first, 1);
    if (second) drawFrame(second, timeline.mix);
  };

  const updateLabels = (progressValue) => {
    const timeline = pickTimeline(progressValue);
    if (timeline.mode === "still") {
      const number = timeline.sceneIndex + 1;
      label.innerHTML = `${String(number).padStart(2, "0")} <i>/</i> ${number === 1 ? "THE INTELLIGENT WORKFORCE" : "BUSINESSES IN MOTION"}`;
      readout.innerHTML = `SCENE ${String(number).padStart(2, "0")} <b>${String(timeline.frameIndex + 1).padStart(3, "0")} / 251</b>`;
      purpose.textContent = number === 1 ? "Connected systems. A smarter first response." : "Customer requests, organized for real teams.";
    } else if (timeline.mode === "handoff") {
      label.innerHTML = "ONE CONNECTED STORY <i>/</i> THE HANDOFF";
      readout.innerHTML = `SCENE 01 → 02 <b>${String(timeline.firstFrame + 1).padStart(3, "0")} / 251</b>`;
      purpose.textContent = "From connected AI to real-world business support.";
    } else {
      const number = timeline.sceneIndex + 1;
      label.innerHTML = `${String(number).padStart(2, "0")} <i>/</i> ${number === 1 ? "THE INTELLIGENT WORKFORCE" : "BUSINESSES IN MOTION"}`;
      readout.innerHTML = `SCENE ${String(number).padStart(2, "0")} <b>${String(timeline.frameIndex + 1).padStart(3, "0")} / 251</b>`;
      purpose.textContent = number === 1 ? "Connected systems. A smarter first response." : "Customer requests, organized for real teams.";
    }
    progress.value = Math.round(progressValue * 100);
  };

  const enqueueFrame = (sceneIndex, frameIndex, priority) => {
    if (frameIndex < 0 || frameIndex >= scenes[sceneIndex].frames) return;
    const key = frameKey(sceneIndex, frameIndex);
    wanted.add(key);
    if (decoded.has(key) || queued.has(key) || loadingFrames.has(key) || failed.has(key)) return;
    const job = { key, sceneIndex, frameIndex, priority, sequence: ++downloadClock };
    queued.set(key, job);
  };

  const fillWantedFrames = (sceneIndex, frameIndex, direction, span) => {
    const ahead = direction >= 0 ? span : Math.max(3, Math.round(span * .3));
    const behind = direction >= 0 ? Math.max(3, Math.round(span * .3)) : span;
    enqueueFrame(sceneIndex, frameIndex, 0);
    for (let offset = 1; offset <= ahead; offset++) enqueueFrame(sceneIndex, frameIndex + (direction >= 0 ? offset : -offset), offset + .03);
    for (let offset = 1; offset <= behind; offset++) enqueueFrame(sceneIndex, frameIndex + (direction >= 0 ? -offset : offset), offset + .35);
  };

  const schedule = (progressValue) => {
    const timeline = pickTimeline(progressValue);
    wanted.clear();
    let windows = [];
    const mobile = window.matchMedia("(max-width: 760px)").matches;
    const span = timeline.mode === "handoff" ? (mobile ? 3 : 9) : (mobile ? 8 : 14);
    if (timeline.mode === "still") {
      windows.push({ sceneIndex: timeline.sceneIndex, frameIndex: timeline.frameIndex, direction: 0 });
    } else if (timeline.mode === "handoff") {
      windows.push({ sceneIndex: 0, frameIndex: timeline.firstFrame, direction: scrollDirection });
      windows.push({ sceneIndex: 1, frameIndex: timeline.secondFrame, direction: scrollDirection });
    } else {
      windows.push({ sceneIndex: timeline.sceneIndex, frameIndex: timeline.frameIndex, direction: scrollDirection });
    }
    if (timeline.mode === "still") {
      enqueueFrame(timeline.sceneIndex, timeline.frameIndex, 0);
    } else {
      for (const window of windows) fillWantedFrames(window.sceneIndex, window.frameIndex, window.direction, span);
    }
    if (timeline.mode === "scene" && timeline.sceneIndex === 0 && progressValue < .25) {
      for (let i = 0; i < (mobile ? 2 : 4); i++) enqueueFrame(1, i, 1.5 + i);
    }
    for (const key of queued.keys()) if (!wanted.has(key)) queued.delete(key);
    trimCache();
    pumpQueue();
  };

  const pumpQueue = () => {
    const concurrency = window.matchMedia("(max-width: 760px)").matches ? 2 : 4;
    while (activeDownloads < concurrency && queued.size) {
      const jobs = [...queued.values()].sort((a, b) => a.priority - b.priority || a.sequence - b.sequence);
      const job = jobs[0];
      queued.delete(job.key);
      if (decoded.has(job.key) || loadingFrames.has(job.key)) continue;
      loadingFrames.add(job.key);
      activeDownloads++;
      const image = new Image();
      image.decoding = "async";
      image.fetchPriority = job.priority < 2 ? "high" : "auto";
      const complete = (success) => {
        activeDownloads--;
        loadingFrames.delete(job.key);
        if (success) {
          decoded.set(job.key, { image, lastUsed: ++lastUsedClock });
          if (isVisible || reducedMotion.matches) {
            render(lastProgress);
            hideLoading();
          }
          trimCache();
        } else {
          failed.add(job.key);
        }
        pumpQueue();
      };
      image.onerror = () => complete(false);
      image.onload = async () => {
        try { if (typeof image.decode === "function") await image.decode(); } catch { /* onload already confirms a usable bitmap */ }
        complete(true);
      };
      image.src = frameUrl(job.sceneIndex, job.frameIndex);
    }
  };

  const measure = () => {
    trackTop = track.getBoundingClientRect().top + window.scrollY;
    trackHeight = track.getBoundingClientRect().height;
    stageHeight = stage.getBoundingClientRect().height;
    stickyTop = Number.parseFloat(window.getComputedStyle(stage).top) || (window.innerWidth <= 760 ? 72 : 82);
    const rect = canvas.getBoundingClientRect();
    pixelRatio = Math.min(window.devicePixelRatio || 1, window.matchMedia("(max-width: 760px)").matches ? 1.5 : 1.8);
    const width = Math.max(1, Math.round(rect.width * pixelRatio));
    const height = Math.max(1, Math.round(rect.height * pixelRatio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      render(lastProgress);
    }
  };

  const updateFromScroll = () => {
    scrollFrame = 0;
    if (!isVisible && !reducedMotion.matches) return;
    const range = Math.max(1, trackHeight - stageHeight);
    const start = trackTop - stickyTop;
    const nextProgress = clamp((window.scrollY - start) / range, 0, 1);
    scrollDirection = nextProgress >= lastProgress ? 1 : -1;
    lastProgress = nextProgress;
    render(lastProgress);
    updateLabels(lastProgress);
    schedule(lastProgress);
    if (decoded.size) hideLoading();
  };

  const queueScrollUpdate = () => {
    if (!scrollFrame) scrollFrame = window.requestAnimationFrame(updateFromScroll);
  };

  const observer = new IntersectionObserver((entries) => {
    isVisible = entries.some((entry) => entry.isIntersecting);
    if (isVisible) {
      measure();
      queueScrollUpdate();
    }
  }, { rootMargin: "120px 0px" });
  observer.observe(track);

  window.addEventListener("scroll", queueScrollUpdate, { passive: true });
  window.addEventListener("resize", () => {
    measure();
    maxCache = window.matchMedia("(max-width: 760px)").matches ? 15 : 27;
    queueScrollUpdate();
  }, { passive: true });

  if (motionControls) {
    const syncMotionMode = () => {
      motionControls.hidden = !reducedMotion.matches;
      document.querySelector(".live-indicator").hidden = reducedMotion.matches;
      measure();
      render(lastProgress);
      updateLabels(lastProgress);
      if (reducedMotion.matches) schedule(lastProgress);
      else if (isVisible) queueScrollUpdate();
    };
    motionControls.querySelectorAll("button").forEach((button) => {
      button.addEventListener("click", () => {
        requestedScene = Number(button.dataset.stillScene) || 0;
        motionControls.querySelectorAll("button").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
        render(lastProgress);
        updateLabels(lastProgress);
        schedule(lastProgress);
      });
    });
    reducedMotion.addEventListener?.("change", syncMotionMode);
    syncMotionMode();
  }

  measure();
  render(0);
  updateLabels(0);
  schedule(0);
  enqueueFrame(1, 0, 1);
  pumpQueue();
  if (decoded.size) hideLoading();
})();
