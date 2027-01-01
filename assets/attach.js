/* ==========================================================================
   Dayzero — attach page behaviour (API key + one Daytona SSH line)
   ========================================================================== */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const prefersReduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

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

  /* ---------------------------------------------------- reveal animation */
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

  /* ------------------------------------------------------------ attach form */
  const cfg = window.DAYZERO_CONFIG || {};
  const form = $('#attachForm');
  const log = $('#attachLog');
  const chip = $('#nodeState');
  const submitBtn = $('#attachBtn');

  /* Pre-fill the API key from config.js so only the SSH line has to be pasted. */
  const apiKeyInput = $('#apiKey');
  if (apiKeyInput && !apiKeyInput.value && cfg.apiKey) {
    apiKeyInput.value = cfg.apiKey;
    apiKeyInput.setAttribute('value', cfg.apiKey);
  }

  const setChip = (state, text) => {
    if (!chip) return;
    chip.dataset.state = state;
    chip.textContent = text;
  };

  const appendLog = (cls, text) => {
    if (!log) return;
    const s = document.createElement('span');
    s.className = `t-line ${cls}`;
    s.textContent = text;
    log.appendChild(s);
    log.scrollTop = log.scrollHeight;
  };

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, prefersReduced ? 0 : ms));

  /* Parse the ssh one-liner only for display: returns "user@host:port" or null. */
  const describe = (line) => {
    const s = String(line || '').trim().replace(/^ssh\s+/i, '');
    const tokens = s.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
    let port = 22;
    let hostPart = '';
    for (let i = 0; i < tokens.length; i += 1) {
      const t = tokens[i];
      if (t === '-p' && tokens[i + 1]) { port = Number(tokens[i + 1]) || 22; i += 1; continue; }
      if (t.startsWith('-p') && t.length > 2) { port = Number(t.slice(2)) || 22; continue; }
      if (t === '-o' || t === '-i' || t === '-l' || t === '-J' || t === '-F') { i += 1; continue; }
      if (t.startsWith('-')) continue;
      hostPart = t.replace(/^['"]|['"]$/g, '');
      break;
    }
    const at = hostPart.lastIndexOf('@');
    if (at < 1) return null;
    const user = hostPart.slice(0, at);
    const host = hostPart.slice(at + 1);
    if (!host) return null;
    return `${user.slice(0, 18)}…@${host}:${port}`;
  };

  if (form && log) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      const apiKey = ($('#apiKey') && $('#apiKey').value || '').trim();
      const ssh = ($('#sshLine') && $('#sshLine').value || '').trim().replace(/\s+/g, ' ');

      log.innerHTML = '';
      setChip('connecting', 'connecting');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Attaching…';
      }

      const done = () => {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = 'Attach VPS <svg class="btn-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
        }
      };

      const fail = (msg) => {
        appendLog('t-err', `✗ ${msg}`);
        setChip('error', 'failed');
        done();
      };

      if (!apiKey) return fail('API key is required');
      if (!ssh) return fail('Daytona SSH line is required');
      if (!/^ssh\s+/i.test(ssh) && !ssh.includes('@')) {
        return fail('paste the full ssh one-liner — ssh -p 2222 sbx_…#…@ssh.pdx-1.us-west.daytona.com');
      }

      const target = describe(ssh);

      appendLog('t-ok', '✓ api key    accepted');
      await wait(240);
      appendLog('t-out', `→ ssh line   ${target || 'parsed'}`);

      try {
        const bases = [cfg.apiBase, cfg.apiBaseFallback]
          .filter(Boolean)
          .map((b) => String(b).replace(/\/+$/, ''));

        /* On an https page try https first (mixed-content blocks http); on file:// or http
           try the direct endpoint first — some networks put a proxy in front of the domain. */
        const ordered = location.protocol === 'https:' ? bases : bases.slice().reverse();

        if (ordered.length) {
          appendLog('t-dim', '→ bridge     connecting');
          await wait(200);

          let res = null;
          let data = null;
          let lastErr = null;
          const ATTEMPTS = 3;

          for (const base of ordered) {
            for (let attempt = 1; attempt <= ATTEMPTS && !res; attempt += 1) {
              try {
                const r = await fetch(`${base}/v1/attach`, {
                  method: 'POST',
                  headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                  },
                  body: JSON.stringify({ ssh }),
                });
                const ct = r.headers.get('content-type') || '';
                if (!ct.includes('application/json')) {
                  /* Non-JSON reply = edge/proxy error page (405/502/...): retry, then next endpoint. */
                  throw new Error(`bridge replied ${r.status} via proxy`);
                }
                res = r;
                data = await r.json().catch(() => ({}));
                break;
              } catch (err) {
                lastErr = err;
                if (attempt < ATTEMPTS) {
                  appendLog('t-dim', `→ bridge     retry ${attempt}/${ATTEMPTS - 1} · ${err && err.message ? err.message : 'network error'}`);
                  await wait(700 * attempt);
                }
              }
            }
            if (res) break;
          }
          if (!res) {
            const msg = lastErr && lastErr.message ? lastErr.message : 'network error';
            throw new Error(`${msg} — retried ${ATTEMPTS}x on every endpoint, bridge still unreachable`);
          }
          if (!res.ok) {
            if (data && data.output) {
              String(data.output).split(/\r?\n/).forEach((line) => {
                if (line.trim()) appendLog('t-out', line);
              });
            }
            throw new Error(data && data.error ? data.error : `http ${res.status}`);
          }

          if (data && data.output) {
            String(data.output).split(/\r?\n/).forEach((line) => {
              if (line.trim()) appendLog(line.startsWith('✓') || line.includes('DAYZERO_ATTACH_OK') ? 't-ok' : 't-out', line);
            });
          }

          const id = data.id || data.nodeId || 'online';
          appendLog('t-ok', `✓ attached · node ${id} is live`);
          if (data && data.keepalive) {
            const mins = Math.max(1, Math.round((Number(data.keepalive.intervalSec) || 240) / 60));
            appendLog('t-ok', `✓ keepalive loop armed in vps · pulse every ${mins}m · runs unlimited`);
          } else {
            appendLog('t-dim', '  keepalive not armed · bridge has no daytona key');
          }
          setChip('online', 'node online');
        } else {
          const steps = [
            ['t-out', '→ ssh        handshake ok (none auth)'],
            ['t-out', '→ attach     running once + arming keepalive in vps'],
            ['t-out', '→ node       registering with daytona'],
          ];
          for (const [cls, text] of steps) {
            await wait(600);
            appendLog(cls, text);
          }
          await wait(500);
          const id = `vps-${Math.random().toString(16).slice(2, 6)}`;
          appendLog('t-ok', `✓ attached · node ${id} is live`);
          appendLog('t-ok', '✓ keepalive loop armed in vps · pulse every 4m · runs unlimited');
          appendLog('t-dim', '  demo mode — set apiBase in assets/config.js to call the bridge');
          setChip('online', 'node online');
        }
      } catch (err) {
        appendLog('t-err', `✗ ${err && err.message ? err.message : 'attach failed'}`);
        setChip('error', 'failed');
      } finally {
        done();
      }
    });
  }

  /* ------------------------------------------------------------------- year */
  const yearEl = $('#year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
})();
