/* ==========================================================================
   Dayzero - attach page behaviour (API key + one Daytona SSH line + VPLink task)
   Flow A (direct):  attach.html -> POST /v1/task?action=start -> VPLink short link
                     user opens short link -> task.html marks it complete
                     GET /v1/task?action=status polled until completed
                     POST /v1/attach { ssh, task } -> attach + in-VPS keepalive
   Flow B (personal link from task.html): attach.html?t=<token>
                     task already complete -> POST /v1/attach { ssh, task } straight away
   ========================================================================== */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const prefersReduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const urlToken = (new URLSearchParams(location.search).get('t') || '').trim();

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
  const taskBox = $('#taskBox');
  const taskUrlEl = $('#taskUrl');
  const taskOpenEl = $('#taskOpen');
  const taskHintEl = $('#taskHint');
  const taskStateEl = $('#taskBoxState');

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

  /* Arriving through the personal link handed out by task.html - the task is already done. */
  if (urlToken && log) {
    log.innerHTML = '';
    appendLog('t-ok', '✓ vplink     personal link · task already complete');
    appendLog('t-out', '→ ready      paste your Daytona SSH line and press "Attach VPS"');
    setChip('idle', 'unlocked');
  }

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
    return `${user.slice(0, 18)}.@${host}:${port}`;
  };

  if (form && log) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      const apiKey = ($('#apiKey') && $('#apiKey').value || '').trim();
      const ssh = ($('#sshLine') && $('#sshLine').value || '').trim().replace(/\s+/g, ' ');

      log.innerHTML = '';
      if (taskBox) taskBox.hidden = true;
      setChip('connecting', 'connecting');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Attaching.';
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
      };

      if (!apiKey) { fail('API key is required'); done(); return; }
      if (!ssh) { fail('Daytona SSH line is required'); done(); return; }
      if (!/^ssh\s+/i.test(ssh) && !ssh.includes('@')) {
        fail('paste the full ssh one-liner - ssh -p 2222 sbx_...#....@ssh.pdx-1.us-west.daytona.com');
        done();
        return;
      }

      const target = describe(ssh);

      /* On an https page try the same-origin proxy first (mixed-content blocks http); on file://
         or http try the direct endpoint first - some networks put a proxy in front of the domain. */
      const bases = [cfg.apiBase, cfg.apiBaseFallback]
        .filter(Boolean)
        .map((b) => String(b).replace(/\/+$/, ''));
      const ordered = location.protocol === 'https:' ? bases : bases.slice().reverse();

      /* One call with retries across every endpoint. Bridge-level JSON errors (4xx/5xx) are
         returned to the caller as-is; only transport/proxy failures are retried. */
      const callApi = async (path, opts = {}) => {
        const { method = 'POST', body = null, auth = true, label = 'bridge' } = opts;
        const ATTEMPTS = 3;
        let lastErr = null;
        for (const base of ordered) {
          for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
            try {
              const headers = { Accept: 'application/json' };
              if (auth) headers.Authorization = `Bearer ${apiKey}`;
              if (body !== null) headers['Content-Type'] = 'application/json';
              const r = await fetch(`${base}${path}`, {
                method,
                headers,
                body: body === null ? undefined : JSON.stringify(body),
              });
              const ct = r.headers.get('content-type') || '';
              if (!ct.includes('application/json')) {
                /* Non-JSON reply = edge/proxy error page: retry, then next endpoint. */
                throw new Error(`${label} replied ${r.status} via proxy`);
              }
              const data = await r.json().catch(() => ({}));
              if (!r.ok) {
                const err = new Error((data && data.error) || `${label} http ${r.status}`);
                err.data = data;
                err.status = r.status;
                err.http = true;
                throw err;
              }
              return data;
            } catch (err) {
              lastErr = err;
              if (err && err.http) throw err;
              if (attempt < ATTEMPTS) {
                appendLog('t-dim', `  ${label} retry ${attempt}/${ATTEMPTS - 1} · ${err && err.message ? err.message : 'network error'}`);
                await wait(700 * attempt);
              }
            }
          }
        }
        throw new Error(`${lastErr && lastErr.message ? lastErr.message : 'network error'} - retried ${ATTEMPTS}x on every endpoint, bridge unreachable`);
      };

      const showTaskBox = (shortUrl, hint, state) => {
        if (!taskBox) return;
        taskBox.hidden = false;
        if (taskUrlEl) taskUrlEl.textContent = shortUrl;
        if (taskOpenEl) taskOpenEl.setAttribute('href', shortUrl);
        if (taskHintEl) taskHintEl.textContent = hint;
        if (taskStateEl) taskStateEl.textContent = state;
      };

      const renderAttached = (data) => {
        if (data && data.output) {
          String(data.output).split(/\r?\n/).forEach((line) => {
            if (line.trim()) appendLog(line.startsWith('✓') || line.includes('DAYZERO_ATTACH_OK') ? 't-ok' : 't-out', line);
          });
        }

        const id = (data && (data.id || data.nodeId)) || 'online';
        appendLog('t-ok', `✓ attached · node ${id} is live`);
        if (data && data.keepalive) {
          const mins = Math.max(1, Math.round((Number(data.keepalive.intervalSec) || 240) / 60));
          appendLog('t-ok', `✓ keepalive loop armed in vps · pulse every ${mins}m · runs unlimited`);
        } else {
          appendLog('t-dim', '  keepalive not armed · bridge has no daytona key');
        }
        if (taskBox && !taskBox.hidden) {
          if (taskHintEl) taskHintEl.textContent = `Unlocked · node ${id} is live with the keepalive loop inside the VPS.`;
          if (taskStateEl) taskStateEl.textContent = 'live';
          taskBox.classList.remove('waiting');
          taskBox.classList.add('done');
        }
        setChip('online', 'node online');
      };

      /* POST /v1/attach with a completed task token. Resolves { data } or { retry: true }
         when the token is not usable any more (expired / missing / not completed). */
      const tryAttach = async (taskToken) => {
        setChip('connecting', 'attaching');
        try {
          const data = await callApi('/v1/attach', { body: { ssh, task: taskToken } });
          return { data };
        } catch (err) {
          if (err && err.http && (err.status === 403 || err.status === 404 || err.status === 410)) {
            return { retry: true, error: err };
          }
          throw err;
        }
      };

      try {
        appendLog('t-ok', '✓ api key    accepted');
        await wait(200);
        appendLog('t-out', `→ ssh line   ${target || 'parsed'}`);

        if (!ordered.length) {
          /* Demo mode (no endpoints configured) - animate the flow only. */
          const steps = [
            ['t-out', '→ task       VPLink task complete (personal link)'],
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
          appendLog('t-dim', '  demo mode - set apiBase in assets/config.js to call the bridge');
          setChip('online', 'node online');
          return;
        }

        let attached = null;

        /* ---- Flow B: personal link from task.html (task already completed) ---- */
        if (urlToken) {
          appendLog('t-out', `→ task       personal link · ${urlToken.slice(0, 8)}…`);
          const r = await tryAttach(urlToken);
          if (r.data) {
            attached = r.data;
          } else {
            appendLog('t-dim', '  task expired or used — starting a fresh VPLink task');
          }
        }

        /* ---- Flow A: start a VPLink task, wait for completion, then attach ---- */
        if (!attached) {
          appendLog('t-dim', '→ task       creating VPLink task');
          const task = await callApi('/v1/task?action=start', { body: { ssh } });
          const token = String((task && task.token) || '');
          const shortUrl = String((task && task.shortUrl) || '');
          if (!token || !shortUrl) throw new Error('bridge did not return a VPLink task link');

          appendLog('t-ok', '✓ vplink     task created');
          appendLog('t-out', `  ${shortUrl}`);
          showTaskBox(shortUrl, 'Link kholo → VPLink task complete → attach apne aap start ho jayega.', 'waiting');
          taskBox && taskBox.classList.add('waiting');
          setChip('waiting', 'vplink task');

          const ttl = Math.min(Math.max(60, Number(task.expiresInSec) || 1800), 2400);
          const deadline = Date.now() + ttl * 1000;
          let completed = false;
          let ticks = 0;
          while (Date.now() < deadline) {
            await wait(2500);
            ticks += 1;
            let st = null;
            try {
              st = await callApi(`/v1/task?action=status&token=${encodeURIComponent(token)}`, { method: 'GET', auth: false, label: 'task' });
            } catch (err) {
              if (err && err.http) throw err;
              /* transport blip while polling - keep waiting */
            }
            if (st && st.status === 'completed') { completed = true; break; }
            if (ticks % 6 === 0) appendLog('t-dim', `  waiting for VPLink task — ${Math.max(0, Math.round((deadline - Date.now()) / 1000))}s left`);
          }
          if (!completed) throw new Error('VPLink task not completed before it expired - press Attach to start a new one');

          appendLog('t-ok', '✓ vplink     task completed');
          showTaskBox(shortUrl, 'Task complete — attaching your VPS…', 'unlocked');
          taskBox && taskBox.classList.remove('waiting');

          const r = await tryAttach(token);
          if (!r.data) throw (r.error || new Error('task no longer valid - press Attach again'));
          attached = r.data;
        }

        renderAttached(attached);
      } catch (err) {
        const d = err && err.data;
        if (d && d.output) {
          String(d.output).split(/\r?\n/).forEach((line) => {
            if (line.trim()) appendLog('t-out', line);
          });
        }
        fail(err && err.message ? err.message : 'attach failed');
      } finally {
        done();
      }
    });
  }

  /* ------------------------------------------------------------------- year */
  const yearEl = $('#year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
})();
