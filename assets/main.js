/* ==========================================================================
   Dayzero — front-end behaviour
   ========================================================================== */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const prefersReduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  /* ------------------------------------------------------------------ nav */
  const nav = $('#nav');
  const bar = $('#scrollBar');

  const onScroll = () => {
    if (nav) nav.classList.toggle('scrolled', window.scrollY > 24);
    if (bar) {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const p = max > 0 ? Math.min(1, window.scrollY / max) : 0;
      bar.style.transform = `scaleX(${p})`;
    }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const burger = $('#burger');
  const navLinks = $('#navLinks');
  if (burger && nav && navLinks) {
    burger.addEventListener('click', () => {
      const open = nav.classList.toggle('open');
      burger.setAttribute('aria-expanded', String(open));
      burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    });
    navLinks.addEventListener('click', (e) => {
      if (e.target.closest('a')) {
        nav.classList.remove('open');
        burger.setAttribute('aria-expanded', 'false');
        burger.setAttribute('aria-label', 'Open menu');
      }
    });
  }

  /* ------------------------------------------------------------- scrollspy */
  const linkMap = new Map();
  $$('.nav-links a').forEach((a) => {
    const href = a.getAttribute('href') || '';
    if (href.startsWith('#') && href.length > 1) linkMap.set(href.slice(1), a);
  });

  if ('IntersectionObserver' in window && linkMap.size) {
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting || !linkMap.has(en.target.id)) return;
        $$('.nav-links a').forEach((a) => a.classList.remove('active'));
        linkMap.get(en.target.id).classList.add('active');
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    linkMap.forEach((_, id) => {
      const el = document.getElementById(id);
      if (el) spy.observe(el);
    });
  }

  /* ---------------------------------------------------- reveal + counters */
  const revealEls = $$('.reveal');
  if ('IntersectionObserver' in window && !prefersReduced) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          en.target.classList.add('in');
          io.unobserve(en.target);
        }
      });
    }, { threshold: 0.12 });
    revealEls.forEach((el) => io.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add('in'));
  }

  const counters = $$('[data-count]');
  const runCounter = (el) => {
    const target = parseFloat(el.dataset.count || '0');
    const suffix = el.dataset.suffix || '';
    if (prefersReduced || !isFinite(target)) {
      el.textContent = `${target}${suffix}`;
      return;
    }
    const t0 = performance.now();
    const dur = 1100;
    const step = (t) => {
      const p = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      el.textContent = `${Math.round(target * e)}${suffix}`;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  if ('IntersectionObserver' in window) {
    const countIO = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          countIO.unobserve(en.target);
          runCounter(en.target);
        }
      });
    }, { threshold: 0.6 });
    counters.forEach((el) => countIO.observe(el));
  } else {
    counters.forEach(runCounter);
  }

  /* -------------------------------------------------------------- spotlight */
  $$('.spot').forEach((card) => {
    card.addEventListener('pointermove', (e) => {
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - r.left}px`);
      card.style.setProperty('--my', `${e.clientY - r.top}px`);
    });
  });

  /* -------------------------------------------------------------- starfield */
  const canvas = $('#stars');
  if (canvas && canvas.getContext) {
    const ctx = canvas.getContext('2d');
    let w = 0;
    let h = 0;
    let stars = [];
    let raf = 0;

    const build = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.min(70, Math.max(24, Math.round((w * h) / 26000)));
      stars = Array.from({ length: n }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: Math.random() * 1.1 + 0.3,
        a: Math.random() * 0.45 + 0.15,
        v: Math.random() * 0.05 + 0.015,
      }));
    };

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      for (const s of stars) {
        if (!prefersReduced) {
          s.y -= s.v;
          if (s.y < -4) {
            s.y = h + 4;
            s.x = Math.random() * w;
          }
        }
        ctx.fillStyle = `rgba(205, 224, 255, ${s.a.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!prefersReduced) raf = requestAnimationFrame(draw);
    };

    build();
    draw();

    let resizeTimer = 0;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        build();
        if (prefersReduced) draw();
      }, 150);
    });

    window.addEventListener('pagehide', () => cancelAnimationFrame(raf), { once: true });
  }

  /* ---------------------------------------------------------- hero terminal */
  const HERO = [
    { c: 't-prompt', t: '$ attach vps' },
    { c: 't-dim', t: '  api key  dz_live_••••••••' },
    { c: 't-dim', t: '  ssh line ssh -p 2222 sbx_…#…@ssh.pdx-1' },
    { c: 't-out', t: '→ ssh    handshake ok' },
    { c: 't-out', t: '→ attach running once + keepalive loop armed in vps' },
    { c: 't-out', t: '→ node   registering with daytona' },
    { c: 't-ok', t: '✓ vps-7f3a is live · 0.8s' },
    { c: 't-ok', t: '✓ keepalive in vps · timer reset at 4:00 + 1:00 left · runs unlimited' },
  ];

  const heroTerm = $('#heroTerm');
  if (heroTerm) {
    if (prefersReduced) {
      heroTerm.innerHTML = HERO.map((l) => `<span class="t-line ${l.c}">${esc(l.t)}</span>`).join('');
    } else {
      let li = 0;
      let ci = 0;
      let html = '';

      const tick = () => {
        if (li >= HERO.length) {
          setTimeout(() => {
            html = '';
            li = 0;
            ci = 0;
            tick();
          }, 4600);
          return;
        }
        const line = HERO[li];
        if (ci <= line.t.length) {
          heroTerm.innerHTML = html +
            `<span class="t-line ${line.c}">${esc(line.t.slice(0, ci))}<span class="caret"></span></span>`;
          ci += 1;
          setTimeout(tick, line.c === 't-prompt' ? 16 : 9);
        } else {
          html += `<span class="t-line ${line.c}">${esc(line.t)}</span>`;
          li += 1;
          ci = 0;
          setTimeout(tick, line.t === '' ? 130 : 210);
        }
      };
      setTimeout(tick, 450);
    }
  }

  /* -------------------------------------------------------------------- FAQ */
  $$('.faq-item').forEach((item) => {
    const btn = $('.faq-q', item);
    if (!btn) return;
    btn.addEventListener('click', () => {
      const open = item.classList.toggle('open');
      btn.setAttribute('aria-expanded', String(open));
    });
  });

  /* ------------------------------------------------------------------- year */
  const yearEl = $('#year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
})();
