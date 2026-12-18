/* Resillio — one film, one scroll
   A single film sits behind the page. Each chapter carries data-film (the
   second of film it should show when its top reaches the top of the screen)
   and data-veil (how much the film is dimmed behind it); the playhead and
   veil are interpolated between chapters, so the film moves only as far and
   as fast as the reader scrolls. Native scrolling stays in charge. */
(() => {
  const root = document.documentElement;
  // ?rm=1 forces the reduced-motion path (QA aid; the CSS side follows the OS setting)
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches || /[?&]rm=1\b/.test(location.search);
  const FINE = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const hasGSAP = !!(window.gsap && window.ScrollTrigger);
  const MOTION = hasGSAP && !RM;
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));

  $$('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });

  // Pinned chapters change page height after setup, so a restored scroll offset
  // lands in the wrong chapter. Start at the top; deep links are re-landed on load.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  if (location.hash.length < 2) window.scrollTo(0, 0);

  /* ------------------------------------------------------------ smooth scroll */
  let lenis = null;
  if (hasGSAP) gsap.registerPlugin(ScrollTrigger);
  if (MOTION && window.Lenis) {
    lenis = new Lenis({ lerp: 0.1, smoothWheel: true, syncTouch: false });
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((t) => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
  }

  const scrollToTarget = (target) => {
    if (lenis) lenis.scrollTo(target, { offset: 0, duration: 1.4, easing: (x) => 1 - Math.pow(1 - x, 4) });
    else target.scrollIntoView({ behavior: RM ? 'auto' : 'smooth' });
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href');
    if (id.length < 2) return;
    const target = document.getElementById(id.slice(1));
    if (!target) return;
    e.preventDefault();
    closeMenu();
    scrollToTarget(target);
    history.replaceState(null, '', id === '#top' ? location.pathname + location.search : id);
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  });

  /* ------------------------------------------------------------ the film */
  const film = $('.film__video');
  const veil = $('.film__veil');
  const lite = window.innerWidth < 768 || (navigator.connection && navigator.connection.saveData);
  let anchors = [];
  let docEnd = 1;
  const filmEnd = () => (film.duration && isFinite(film.duration) ? film.duration - 0.05 : 28.9);

  const measure = () => {
    anchors = $$('[data-film]').map((el) => ({
      y: el.getBoundingClientRect().top + window.scrollY,
      t: parseFloat(el.dataset.film),
      v: parseFloat(el.dataset.veil || '0.6'),
    })).sort((a, b) => a.y - b.y);
    docEnd = Math.max(1, root.scrollHeight - window.innerHeight);
  };
  const sample = (y) => {
    if (!anchors.length) return { t: 0, v: 0.5 };
    if (y <= anchors[0].y) return { t: anchors[0].t, v: anchors[0].v };
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      const b = anchors[i + 1] || { y: Math.max(docEnd, a.y + 1), t: filmEnd(), v: a.v };
      if (y < b.y) {
        const k = (y - a.y) / (b.y - a.y);
        return { t: a.t + (b.t - a.t) * k, v: a.v + (b.v - a.v) * k };
      }
    }
    return { t: filmEnd(), v: anchors[anchors.length - 1].v };
  };

  if (!RM) {
    $$('source', film).forEach((s) => { s.src = (lite && s.dataset.srcMobile) || s.dataset.src; });
    film.load();
    // iOS only paints seeked frames after the video has played once
    film.addEventListener('loadeddata', () => {
      const p = film.play();
      if (p) p.then(() => film.pause()).catch(() => {});
    }, { once: true });
  }

  // Paint the film through a canvas: a paused <video> that has just seeked is not
  // repainted reliably by every compositor, so each seeked frame is drawn here,
  // covering the viewport the way object-fit: cover would. The <video> stays
  // underneath as the poster and fallback.
  const canvas = $('.film__canvas');
  const ctx = canvas && canvas.getContext('2d');
  function paint() {
    if (!ctx || film.readyState < 2 || !film.videoWidth) return;
    const cw = canvas.width, ch = canvas.height, vw = film.videoWidth, vh = film.videoHeight;
    const s = Math.max(cw / vw, ch / vh);
    const w = vw * s, h = vh * s;
    ctx.drawImage(film, (cw - w) / 2, (ch - h) / 2, w, h);
  }
  const sizeCanvas = () => {
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    paint();
  };
  if (!RM && ctx) {
    film.addEventListener('seeked', paint);
    film.addEventListener('loadeddata', paint);
    window.addEventListener('resize', sizeCanvas);
    sizeCanvas();
  }

  measure();
  let playhead = sample(window.scrollY).t;
  let veilNow = sample(window.scrollY).v;
  veil.style.opacity = veilNow;
  const tick = () => {
    const s = sample(window.scrollY);
    playhead += (s.t - playhead) * (RM ? 1 : 0.2);
    veilNow += (s.v - veilNow) * (RM ? 1 : 0.1);
    veil.style.opacity = veilNow.toFixed(3);
    if (!RM && film.readyState >= 2 && !film.seeking && Math.abs(film.currentTime - playhead) > 0.04) {
      try { film.currentTime = playhead; } catch (err) { /* not seekable yet */ }
    }
  };
  if (hasGSAP) gsap.ticker.add(tick);
  else { const loop = () => { tick(); requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
  window.addEventListener('resize', measure);
  if (hasGSAP) ScrollTrigger.addEventListener('refresh', measure);

  /* ------------------------------------------------------------ loader */
  let loaded = false;
  const finishLoading = () => {
    if (loaded) return;
    loaded = true;
    root.classList.remove('is-loading');
    playIntro();
  };
  if (RM) finishLoading();
  else {
    const poster = new Image();
    poster.onload = poster.onerror = () => setTimeout(finishLoading, 250);
    poster.src = 'assets/img/s-hero.webp';
    setTimeout(finishLoading, 1400);
  }
  function playIntro() {
    if (!MOTION) return;
    gsap.timeline({ defaults: { ease: 'expo.out' } })
      .from([film, canvas].filter(Boolean), { scale: 1.12, duration: 2.4, ease: 'power3.out' }, 0)
      .from('[data-intro-line]', { yPercent: 115, duration: 1.5, stagger: 0.09 }, 0.15)
      .from('[data-intro]', { y: 24, autoAlpha: 0, duration: 1.2, stagger: 0.08 }, 0.55)
      .from('.nav', { y: -20, autoAlpha: 0, duration: 1 }, 0.6);
  }

  /* ------------------------------------------------------------ nav */
  const nav = $('#nav');
  const menuBtn = $('.nav__menu');
  const navLinks = $$('.nav__links a');
  // Past the first 40px the bar becomes a centred pill and stays in view (no hide-on-scroll).
  const onScrollNav = () => nav.classList.toggle('is-scrolled', window.scrollY > 40);
  const setActive = () => {
    const mid = window.innerHeight * 0.45;
    let current = null;
    for (const a of navLinks) {
      const sec = document.getElementById(a.hash.slice(1));
      if (!sec) continue;
      const r = sec.getBoundingClientRect();
      if (r.top <= mid && r.bottom > mid) current = a;
    }
    navLinks.forEach((a) => (a === current ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
  };
  let navTick = false;
  window.addEventListener('scroll', () => {
    onScrollNav();
    if (navTick) return;
    navTick = true;
    requestAnimationFrame(() => { setActive(); navTick = false; });
  }, { passive: true });
  onScrollNav();
  setActive();

  /* ------------------------------------------------------------ mobile menu */
  const menu = $('#menu');
  const main = $('#main');
  function openMenu() {
    menu.hidden = false;
    requestAnimationFrame(() => menu.classList.add('is-open'));
    menuBtn.setAttribute('aria-expanded', 'true');
    menuBtn.querySelector('.nav__menu-label').textContent = 'Close';
    main.inert = true;
    lenis && lenis.stop();
    document.body.style.overflow = 'hidden';
    setTimeout(() => menu.querySelector('a').focus(), 350);
  }
  function closeMenu() {
    if (menuBtn.getAttribute('aria-expanded') !== 'true') return;
    menu.classList.remove('is-open');
    menuBtn.setAttribute('aria-expanded', 'false');
    menuBtn.querySelector('.nav__menu-label').textContent = 'Menu';
    main.inert = false;
    lenis && lenis.start();
    document.body.style.overflow = '';
    setTimeout(() => { if (!menu.classList.contains('is-open')) menu.hidden = true; }, 800);
  }
  menuBtn.addEventListener('click', () => (menuBtn.getAttribute('aria-expanded') === 'true' ? closeMenu() : openMenu()));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menuBtn.getAttribute('aria-expanded') === 'true') { closeMenu(); menuBtn.focus(); }
  });
  matchMedia('(min-width: 961px)').addEventListener('change', (e) => e.matches && closeMenu());

  /* ------------------------------------------------------------ magnetic buttons */
  if (MOTION && FINE) {
    $$('.magnetic').forEach((el) => {
      const xTo = gsap.quickTo(el, 'x', { duration: 0.6, ease: 'power3.out' });
      const yTo = gsap.quickTo(el, 'y', { duration: 0.6, ease: 'power3.out' });
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        xTo((e.clientX - (r.left + r.width / 2)) * 0.22);
        yTo((e.clientY - (r.top + r.height / 2)) * 0.3);
      });
      el.addEventListener('pointerleave', () => { xTo(0); yTo(0); });
    });
  }

  /* ------------------------------------------------------------ form → email */
  const form = $('#inquiry');
  if (form) {
    const note = $('#form-note');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      let firstBad = null;
      $$('[required]', form).forEach((f) => {
        const bad = !f.value.trim() || (f.type === 'email' && !/^\S+@\S+\.\S+$/.test(f.value));
        f.closest('.field').classList.toggle('is-invalid', bad);
        f.setAttribute('aria-invalid', bad ? 'true' : 'false');
        if (bad && !firstBad) firstBad = f;
      });
      if (firstBad) {
        note.textContent = 'Please complete the required fields marked *.';
        note.classList.add('is-error');
        firstBad.focus();
        return;
      }
      const d = Object.fromEntries(new FormData(form));
      const body = [
        `Name: ${d.first} ${d.last}`, `Email: ${d.email}`, d.phone && `Phone: ${d.phone}`,
        `Company / agency: ${d.company}`, `Inquiry type: ${d.inquiry}`,
        d.org && `Organization type: ${d.org}`, d.budget && `Budget range: ${d.budget}`, '', d.message,
      ].filter((x) => typeof x === 'string').join('\n');
      const subject = `Inquiry — ${d.inquiry} — ${d.company}`;
      window.location.href = `mailto:Cs@resillio.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      note.classList.remove('is-error');
      note.textContent = 'Your email app should open with the message ready to send. If it does not, email Cs@resillio.com directly.';
    });
    form.addEventListener('input', (e) => {
      const f = e.target.closest('.field');
      if (f && f.classList.contains('is-invalid') && e.target.value.trim()) { f.classList.remove('is-invalid'); e.target.setAttribute('aria-invalid', 'false'); }
    });
  }

  if (!MOTION) return; // ---- everything below is motion only ----

  /* ------------------------------------------------------------ reveals */
  gsap.utils.toArray('[data-reveal]').forEach((el) => {
    gsap.from(el, { y: 32, autoAlpha: 0, duration: 1.2, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 88%', once: true } });
  });
  gsap.utils.toArray('[data-rise]').forEach((el, i) => {
    gsap.from(el, { yPercent: 110, duration: 1.4, ease: 'expo.out', delay: (i % 3) * 0.08,
      scrollTrigger: { trigger: el.closest('h2') || el, start: 'top 85%', once: true } });
  });

  /* Hero copy lifts away as the film carries on */
  gsap.timeline({ scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } })
    .to('[data-hero-content]', { yPercent: -16, autoAlpha: 0.1, ease: 'none' }, 0)
    .to('.hero__foot', { autoAlpha: 0, ease: 'none', duration: 0.3 }, 0);

  /* Principle: words brighten as you read them */
  const pText = $('[data-words]');
  if (pText) {
    const words = pText.textContent.trim().split(/\s+/);
    pText.setAttribute('aria-label', pText.textContent.trim());
    pText.innerHTML = words.map((w) => `<span class="w" aria-hidden="true">${w}</span>`).join(' ');
    gsap.fromTo($$('.w', pText), { opacity: 0.16 }, {
      opacity: 1, stagger: 0.1, ease: 'none',
      scrollTrigger: { trigger: pText, start: 'top 80%', end: 'bottom 45%', scrub: true },
    });
  }

  /* About image: mask opens, image settles */
  gsap.utils.toArray('[data-clip]').forEach((fig) => {
    const img = $('img', fig);
    gsap.timeline({ scrollTrigger: { trigger: fig, start: 'top 90%', end: 'top 35%', scrub: true } })
      .fromTo(fig, { clipPath: 'inset(6% 6% 6% 6%)' }, { clipPath: 'inset(0% 0% 0% 0%)', ease: 'none' }, 0)
      .fromTo(img, { scale: 1.1 }, { scale: 1, ease: 'none' }, 0);
  });

  /* Government colonnade: depth */
  gsap.utils.toArray('[data-parallax]').forEach((img) => {
    gsap.fromTo(img, { yPercent: -8 }, { yPercent: 8, ease: 'none',
      scrollTrigger: { trigger: img.parentElement, start: 'top bottom', end: 'bottom top', scrub: true } });
  });

  /* Interlude: the line drifts through the unveiled film */
  gsap.fromTo('.interlude__text', { yPercent: 40 }, { yPercent: -40, ease: 'none',
    scrollTrigger: { trigger: '.interlude', start: 'top bottom', end: 'bottom top', scrub: true } });

  /* Divisions: the split opens like a door */
  const split = $('[data-split]');
  if (split) {
    gsap.fromTo(split, { clipPath: 'inset(8% 22% 0% 22%)' }, { clipPath: 'inset(0% 0% 0% 0%)', ease: 'none',
      scrollTrigger: { trigger: split, start: 'top 95%', end: 'top 20%', scrub: true } });
    $$('.division__text', split).forEach((t) => gsap.from(t.children, {
      y: 28, autoAlpha: 0, stagger: 0.08, duration: 1.2, ease: 'expo.out',
      scrollTrigger: { trigger: t, start: 'top 85%', once: true } }));
  }

  const countUp = (b) => {
    const to = +b.dataset.count; const o = { v: 0 };
    gsap.to(o, { v: to, duration: to > 20 ? 1.4 : 0.9, ease: 'power2.out', onUpdate: () => { b.textContent = Math.round(o.v); } });
  };
  const stepper = (items, onChange) => {
    let idx = -1;
    return (p) => {
      const i = Math.min(items.length - 1, Math.floor(p * items.length * 0.999));
      if (i === idx) return;
      items.forEach((el, k) => { el.classList.toggle('is-active', k === i); el.classList.toggle('is-prev', k < i); });
      onChange && onChange(i);
      idx = i;
    };
  };

  const mm = gsap.matchMedia();

  /* ---------------- desktop: pinned chapters over the film ---------------- */
  mm.add('(min-width: 961px) and (min-height: 620px)', () => {
    const cleanups = [];

    // Proof — one figure at a time; the count runs on time so it always lands on the real number
    const proof = $('.proof');
    const stats = $$('.stat', proof);
    proof.classList.add('pinned');
    let shown = -1;
    const ptl = gsap.timeline({
      scrollTrigger: {
        trigger: proof, start: 'top top', end: `+=${stats.length * 70}%`, pin: '.proof__pin', scrub: 0.6, anticipatePin: 1,
        onUpdate: (st) => {
          const i = Math.min(stats.length - 1, Math.floor(st.progress * stats.length * 0.999));
          if (i !== shown) { shown = i; countUp($('b', stats[i])); }
        },
      },
    });
    stats.forEach((st, i) => {
      ptl.fromTo(st, { autoAlpha: 0, yPercent: 18 }, { autoAlpha: 1, yPercent: 0, duration: 0.5, ease: 'power2.out' }, i);
      if (i < stats.length - 1) ptl.to(st, { autoAlpha: 0, yPercent: -14, duration: 0.4, ease: 'power2.in' }, i + 0.72);
    });
    ptl.to('.proof__progress i', { scaleX: 1, ease: 'none', duration: stats.length }, 0);
    cleanups.push(() => { proof.classList.remove('pinned'); stats.forEach((s) => { gsap.set(s, { clearProps: 'all' }); $('b', s).textContent = $('b', s).dataset.count; }); });

    // Capabilities — the visual swaps while the text advances 01 → 06
    const caps = $('.caps');
    if (caps) {
    const capItems = $$('.cap', caps);
    const capImgs = $$('.caps__visuals img', caps);
    const counter = $('.caps__counter b', caps);
    caps.classList.add('pinned');
    const capStep = stepper(capItems, (i) => {
      capImgs.forEach((im, k) => { im.classList.toggle('is-active', k === i); im.classList.toggle('is-prev', k === i - 1); });
      counter.textContent = String(i + 1).padStart(2, '0');
    });
    capStep(0);
    ScrollTrigger.create({
      trigger: '.caps__pin', start: 'top top', end: `+=${capItems.length * 60}%`, pin: true, anticipatePin: 1,
      onUpdate: (st) => { capStep(st.progress); gsap.set('.caps__rail i', { scaleY: st.progress }); },
    });
    cleanups.push(() => { caps.classList.remove('pinned'); [...capItems, ...capImgs].forEach((el) => el.classList.remove('is-active', 'is-prev')); });
    }

    // Solutions — horizontal chapters while the corridor film moves forward
    const sols = $('.sols');
    const track = $('[data-track]', sols);
    sols.classList.add('pinned');
    const dist = () => track.scrollWidth - window.innerWidth;
    const htl = gsap.to(track, {
      x: () => -dist(), ease: 'none',
      scrollTrigger: {
        trigger: sols, start: 'top top', end: () => `+=${dist()}`, pin: '.sols__pin', scrub: 0.8,
        invalidateOnRefresh: true, anticipatePin: 1,
        onUpdate: (st) => gsap.set('.sols__progress i', { scaleX: st.progress }),
      },
    });
    $$('.sol:not(.sol--intro)', sols).forEach((panel) => {
      gsap.fromTo($('.sol__media img', panel), { xPercent: -6 }, { xPercent: 6, ease: 'none',
        scrollTrigger: { trigger: panel, containerAnimation: htl, start: 'left right', end: 'right left', scrub: true } });
      gsap.from($$('.sol__text > *', panel), { autoAlpha: 0, x: 60, stagger: 0.06, ease: 'power2.out',
        scrollTrigger: { trigger: panel, containerAnimation: htl, start: 'left 80%', end: 'left 35%', scrub: true } });
    });
    cleanups.push(() => { sols.classList.remove('pinned'); gsap.set(track, { clearProps: 'transform' }); });

    // Work — the four steps advance as the corridor opens into light
    const work = $('.work');
    const steps = $$('.step', work);
    work.classList.add('pinned');
    const workStep = stepper(steps);
    workStep(0);
    ScrollTrigger.create({
      trigger: '.work__pin', start: 'top top', end: `+=${steps.length * 60}%`, pin: true, anticipatePin: 1,
      onUpdate: (st) => { workStep(st.progress); gsap.set('.work__rail i', { scaleX: st.progress }); },
    });
    cleanups.push(() => { work.classList.remove('pinned'); steps.forEach((s) => s.classList.remove('is-active', 'is-prev')); });

    return () => cleanups.forEach((fn) => fn());
  });

  /* ---------------- small screens: flowing versions ---------------- */
  mm.add('(max-width: 960px), (max-height: 619px)', () => {
    $$('.stat b').forEach((b) => ScrollTrigger.create({ trigger: b, start: 'top 85%', once: true, onEnter: () => countUp(b) }));
    $$('.cap, .sol:not(.sol--intro), .step').forEach((el) => gsap.from(el, {
      y: 36, autoAlpha: 0, duration: 1.2, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 88%', once: true } }));
  });

  // Fonts and lazy images change layout; keep pin distances and film anchors honest.
  document.fonts && document.fonts.ready.then(() => ScrollTrigger.refresh());
  window.addEventListener('load', () => {
    ScrollTrigger.refresh();
    const target = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
    if (target) {
      const y = target.getBoundingClientRect().top + window.scrollY;
      if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
      else window.scrollTo(0, y);
    }
  });
})();
