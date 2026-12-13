(() => {
  const canvas = document.getElementById('sequence');
  const ctx = canvas.getContext('2d', { alpha: true });
  const frameCount = 442;
  const frameCache = new Map();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let width = 0, height = 0, dpr = 1, scheduled = false;
  let lastFrame = 0;

  function getFrame(index) {
    if (index < 0 || index >= frameCount) return null;
    if (frameCache.has(index)) {
      const cached = frameCache.get(index);
      cached.used = performance.now();
      return cached;
    }
    const image = new Image();
    image.decoding = 'async';
    const entry = { image, ready: false, failed: false, used: performance.now() };
    frameCache.set(index, entry);
    image.onload = () => { entry.ready = true; requestRender(); };
    image.onerror = () => { entry.failed = true; requestRender(); };
    image.src = `public/frames/frame-${String(index + 1).padStart(4, '0')}.jpg`;
    return entry;
  }
  function warmFrames(center, direction) {
    // Keep a small, nearby decode window. The full 442-frame sequence is requested as needed,
    // avoiding hundreds of simultaneous image decodes on memory-constrained phones.
    const low = Math.max(0, center - (direction < 0 ? 9 : 3));
    const high = Math.min(frameCount - 1, center + (direction < 0 ? 3 : 9));
    for (let index = low; index <= high; index++) getFrame(index);
    if (frameCache.size > 22) {
      const removable = [...frameCache.entries()]
        .filter(([index, entry]) => Math.abs(index - center) > 2 && (entry.ready || entry.failed))
        .sort((a, b) => a[1].used - b[1].used);
      while (frameCache.size > 18 && removable.length) frameCache.delete(removable.shift()[0]);
    }
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    render();
  }
  function paint(image, alpha) {
    if (!image || !image.naturalWidth || alpha <= 0) return;
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
    const w = image.naturalWidth * scale;
    const h = image.naturalHeight * scale;
    ctx.globalAlpha = alpha;
    ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
  }
  function render() {
    scheduled = false;
    if (!width || !height) return;
    ctx.clearRect(0, 0, width, height);
    const total = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const progress = reducedMotion.matches ? 0 : Math.max(0, Math.min(1, window.scrollY / total));
    const framePosition = progress * (frameCount - 1);
    const frameIndex = Math.floor(framePosition);
    const fraction = framePosition - frameIndex;
    const direction = frameIndex < lastFrame ? -1 : 1;
    lastFrame = frameIndex;
    warmFrames(frameIndex, direction);
    const current = getFrame(frameIndex);
    const next = getFrame(Math.min(frameCount - 1, frameIndex + 1));
    let base = current?.ready ? current.image : null;
    let adjacent = next?.ready ? next.image : null;
    if (!base || (current?.failed && !adjacent)) {
      const nearest = [...frameCache.entries()]
        .filter(([, entry]) => entry.ready)
        .sort((a, b) => Math.abs(a[0] - framePosition) - Math.abs(b[0] - framePosition))[0];
      base = nearest?.[1].image || base;
      adjacent = null;
    }
    paint(base, 1);
    if (adjacent && adjacent !== base && !reducedMotion.matches) paint(adjacent, fraction);
    ctx.globalAlpha = 1;
  }
  function requestRender() {
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(render);
    }
  }
  window.addEventListener('scroll', requestRender, { passive: true });
  window.addEventListener('resize', resize, { passive: true });
  reducedMotion.addEventListener?.('change', requestRender);
  warmFrames(0, 1);
  resize();

  const menuButton = document.querySelector('.menu-toggle');
  const nav = document.querySelector('.nav-links');
  menuButton.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    menuButton.setAttribute('aria-expanded', String(open));
    menuButton.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  });
  nav.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => {
    nav.classList.remove('open');
    menuButton.setAttribute('aria-expanded', 'false');
  }));

  const industryButtons = [...document.querySelectorAll('.industry')];
  const detail = document.querySelector('.industry-detail p');
  industryButtons.forEach((button) => button.addEventListener('click', () => {
    industryButtons.forEach((item) => {
      const selected = item === button;
      item.classList.toggle('active', selected);
      item.setAttribute('aria-expanded', String(selected));
    });
    detail.textContent = button.dataset.detail;
  }));

  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: .12 });
  document.querySelectorAll('.reveal').forEach((el) => revealObserver.observe(el));

  const dateInput = document.querySelector('input[name="date"]');
  dateInput.min = new Date().toLocaleDateString('en-CA');
  document.getElementById('request-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const values = Object.fromEntries(new FormData(form).entries());
    const subject = `Free consultation request — ${values.business}`;
    const message = [
      'AI AGENTS consultation request (not a confirmed booking)',
      '',
      `Name: ${values.name}`,
      `Business: ${values.business}`,
      `Email: ${values.email}`,
      `WhatsApp: ${values.whatsapp}`,
      `Industry: ${values.industry}`,
      `Interested in: ${values.service}`,
      `Preferred date: ${values.date || 'No preference'}`,
      `Preferred time: ${values.time || 'No preference'}`,
      '',
      `Requirements: ${values.requirements || 'Not provided'}`
    ].join('\n');
    const status = form.querySelector('.form-status');
    status.textContent = 'Your email app will open with the request details. The appointment is not confirmed until our team replies.';
    window.location.href = `mailto:agenticai1635@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
  });
})();
