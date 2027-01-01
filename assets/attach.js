/* ==========================================================================
   Dayzero - attach page behaviour (API key + one Daytona SSH line + VPLink task popup)
   Flow A (direct):  attach.html -> popup opens -> POST /v1/task?action=start
                     popup shows the VPLink short link -> user opens it
                     task.html verifies + tells the user to come back
                     this page polls /v1/task?action=status (plus broadcast/storage ping)
                     completed -> POST /v1/attach { ssh, task } -> VPS attached + keepalive
   Flow B (personal link attach.html?t=<token>): task already complete -> attach directly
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

  /* VPLink task popup */
  const modal = $('#taskModal');
  const modalClose = $('#taskModalClose');
  const modalTitle = $('#taskModalTitle');
  const stepStartEl = $('#stepStart');
  const stepLinkEl = $('#stepLink');
  const stepVerifyEl = $('#stepVerify');
  const stepAttachEl = $('#stepAttach');
  const taskOpenEl = $('#taskOpen');
  const taskUrlEl = $('#taskUrl');
  const taskHintEl = $('#taskHint');
  const taskDoneEl = $('#taskDone');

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

  /* ------------------------------------------------------- popup helpers */
  const setStep = (name, state) => {
    if (!modal) return;
    const li = modal.querySelector(`.task-steps li[data-step="${name}"]`);
    if (!li) return;
    li.classList.remove('active', 'done', 'error');
    if (state) li.classList.add(state);
  };

  const openModal = () => {
    if (!modal) return;
    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    if (taskDoneEl) taskDoneEl.hidden = true;
    ['start', 'link', 'verify', 'attach'].forEach((s) => setStep(s, ''));
    if (modalTitle) modalTitle.textContent = 'Task start — verify to unlock';
    if (taskOpenEl) taskOpenEl.hidden = true;
    if (taskUrlEl) { taskUrlEl.hidden = true; taskUrlEl.textContent = ''; }
    if (stepStartEl) stepStartEl.textContent = 'VPLink task ban raha hai…';
    if (stepLinkEl) stepLinkEl.textContent = 'link kholo aur verification poora karo';
    if (stepVerifyEl) stepVerifyEl.textContent = 'waiting for verification…';
    if (stepAttachEl) stepAttachEl.textContent = 'idle';
    if (taskHintEl) taskHintEl.textContent = 'Task start ho raha hai…';
  };

  const closeModal = () => {
    if (!modal) return;
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
  };

  if (modalClose) modalClose.addEventListener('click', closeModal);
  if (taskDoneEl) taskDoneEl.addEventListener('click', closeModal);
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-modal-close')) closeModal();
    });
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.hidden) closeModal();
  });

  /* Cross-tab ping: task.html broadcasts + drops localStorage when the task completes. */
  let signalToken = '';
  const noteComplete = (token) => {
    if (!token) return;
    signalToken = token;
    try { localStorage.setItem('dz_ack_' + token, String(Date.now())); } catch (e) { /* private mode */ }
  };
  try {
    if ('BroadcastChannel' in window) {
      const bc = new BroadcastChannel('dayzero-vplink');
      bc.onmessage = (ev) => {
        const d = ev.data || {};
        if (d.type === 'completed' && d.token) noteComplete(d.token);
      };
    }
  } catch (e) { /* old browser */ }
  window.addEventListener('storage', (e) => {
    if (e.key !== 'dz_vplink_done' || !e.newValue) return;
    try {
      const d = JSON.parse(e.newValue);
      if (d && d.token) noteComplete(d.token);
    } catch (err) { /* ignore */ }
  });

  /* Arriving through the personal link handed out by task.html - the task is already done. */
  if (urlToken && log) {
    log.innerHTML = '';
    appendLog('t-ok', '✓ vplink     personal link · task verified');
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

  /* Keepalive label from the bridge payload: steps [60, 240] -> "4:00 + 1:00 mark". */
  const keepaliveLabel = (ka) => {
    const steps = (ka && Array.isArray(ka.steps) && ka.steps.length ? ka.steps : [60, (ka && ka.intervalSec) || 240])
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && n > 0)
      .sort((a, b) => a - b);
    const timeout = Number((ka && ka.timeoutSec) || 300);
    const fmt = (left) => {
      const m = Math.floor(left / 60);
      const s = left % 60;
      return `${m}:${String(s).padStart(2, '0')}`;
    };
    const marks = steps.map((st) => fmt(Math.max(0, timeout - st)));
    return marks.length ? marks.join(' + ') : '4:00 + 1:00';
  };

  if (form && log) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      const apiKey = ($('#apiKey') && $('#apiKey').value || '').trim();
      const ssh = ($('#sshLine') && $('#sshLine').value || '').trim().replace(/\s+/g, ' ');

      log.innerHTML = '';
      openModal();
      signalToken = '';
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
        if (taskHintEl) taskHintEl.textContent = `✗ ${msg}`;
        if (modalTitle) modalTitle.textContent = 'Attach failed';
        if (taskDoneEl) taskDoneEl.hidden = false;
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

      const showLink = (shortUrl) => {
        if (taskOpenEl) {
          taskOpenEl.hidden = false;
          taskOpenEl.setAttribute('href', shortUrl);
        }
        if (taskUrlEl) {
          taskUrlEl.hidden = false;
          taskUrlEl.textContent = shortUrl;
        }
        if (taskHintEl) taskHintEl.textContent = 'Link kholo → VPLink task verify karo → wapas aao, attach khud chal jayega.';
      };

      /* POST /v1/attach with a completed task token. */
      const tryAttach = async (taskToken) => {
        setStep('attach', 'active');
        if (stepAttachEl) stepAttachEl.textContent = 'ssh + attach chal raha hai…';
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

      const renderAttached = (data) => {
        if (data && data.output) {
          String(data.output).split(/\r?\n/).forEach((line) => {
            if (line.trim()) appendLog(line.startsWith('✓') || line.includes('DAYZERO_ATTACH_OK') ? 't-ok' : 't-out', line);
          });
        }

        const id = (data && (data.id || data.nodeId)) || 'online';
        appendLog('t-ok', `✓ attached · node ${id} is live`);
        if (data && data.keepalive) {
          appendLog('t-ok', `✓ keepalive loop armed in vps · double pulse at ${keepaliveLabel(data.keepalive)} remaining · runs unlimited`);
        } else {
          appendLog('t-dim', '  keepalive not armed · bridge has no daytona key');
        }

        ['start', 'link', 'verify', 'attach'].forEach((s) => setStep(s, 'done'));
        if (modalTitle) modalTitle.textContent = `VPS attached — node ${id}`;
        if (stepAttachEl) stepAttachEl.textContent = `node ${id} live · keepalive armed in vps`;
        if (taskHintEl) taskHintEl.textContent = `✓ VPS attached. Keepalive loop VPS ke andar chal raha hai — box unlimited chalega.`;
        if (taskDoneEl) taskDoneEl.hidden = false;
        if (taskOpenEl) taskOpenEl.hidden = true;
        setChip('online', 'node online');
      };

      /* Wait for a task token to become completed (poll + cross-tab ping). */
      const waitForCompletion = async (token, expiresInSec) => {
        const ttl = Math.min(Math.max(60, Number(expiresInSec) || 1800), 2400);
        const deadline = Date.now() + ttl * 1000;
        let ticks = 0;
        while (Date.now() < deadline) {
          if (signalToken === token) return true;
          await wait(2500);
          ticks += 1;
          if (signalToken === token) return true;
          let st = null;
          try {
            st = await callApi(`/v1/task?action=status&token=${encodeURIComponent(token)}`, { method: 'GET', auth: false, label: 'task' });
          } catch (err) {
            if (err && err.http) throw err;
            /* transport blip while polling - keep waiting */
          }
          if (st && st.status === 'completed') return true;
          if (ticks % 6 === 0) {
            const left = Math.max(0, Math.round((deadline - Date.now()) / 1000));
            if (stepVerifyEl) stepVerifyEl.textContent = `waiting for verification… ${left}s`;
            appendLog('t-dim', `  waiting for VPLink task — ${left}s left`);
          }
        }
        return false;
      };

      try {
        appendLog('t-ok', '✓ api key    accepted');
        await wait(200);
        appendLog('t-out', `→ ssh line   ${target || 'parsed'}`);

        if (!ordered.length) {
          /* Demo mode (no endpoints configured) - animate the flow only. */
          setStep('start', 'active');
          await wait(500);
          setStep('start', 'done');
          setStep('link', 'active');
          if (stepLinkEl) stepLinkEl.textContent = 'demo link (no bridge configured)';
          await wait(600);
          setStep('link', 'done');
          setStep('verify', 'active');
          await wait(500);
          setStep('verify', 'done');
          setStep('attach', 'active');
          await wait(600);
          const id = `vps-${Math.random().toString(16).slice(2, 6)}`;
          appendLog('t-ok', `✓ attached · node ${id} is live`);
          appendLog('t-ok', '✓ keepalive loop armed in vps · double pulse at 4:00 + 1:00 remaining · runs unlimited');
          appendLog('t-dim', '  demo mode - set apiBase in assets/config.js to call the bridge');
          ['start', 'link', 'verify', 'attach'].forEach((s) => setStep(s, 'done'));
          if (modalTitle) modalTitle.textContent = `VPS attached — node ${id}`;
          if (taskHintEl) taskHintEl.textContent = '✓ demo attach complete.';
          if (taskDoneEl) taskDoneEl.hidden = false;
          setChip('online', 'node online');
          return;
        }

        let attached = null;

        /* ---- Flow B: personal link from task.html (task already verified) ---- */
        if (urlToken) {
          setStep('start', 'done');
          setStep('link', 'done');
          setStep('verify', 'active');
          appendLog('t-out', `→ task       personal link · ${urlToken.slice(0, 8)}…`);
          let st = null;
          try {
            st = await callApi(`/v1/task?action=status&token=${encodeURIComponent(urlToken)}`, { method: 'GET', auth: false, label: 'task' });
          } catch (err) {
            if (err && err.http && (err.status === 404 || err.status === 410)) st = { status: 'gone' };
            else if (err && err.http) throw err;
          }
          if (st && st.status === 'used') {
            const nodeId = st.nodeId || 'vps';
            appendLog('t-ok', `✓ vplink     yeh task pehle hi attach ho chuka hai · node ${nodeId}`);
            renderAttached({ id: nodeId, output: '', keepalive: null });
            attached = { already: true };
          } else if (st && st.status === 'completed') {
            const r = await tryAttach(urlToken);
            if (r.data) attached = r.data;
          }
        }

        /* ---- Flow A: VPLink task popup -> start -> wait -> attach ---- */
        if (!attached) {
          setStep('start', 'active');
          appendLog('t-dim', '→ task       creating VPLink task');
          const task = await callApi('/v1/task?action=start', { body: { ssh } });
          const token = String((task && task.token) || '');
          const shortUrl = String((task && task.shortUrl) || '');
          if (!token || !shortUrl) throw new Error('bridge did not return a VPLink task link');

          appendLog('t-ok', '✓ vplink     task created');
          appendLog('t-out', `  ${shortUrl}`);
          setStep('start', 'done');
          setStep('link', 'active');
          if (stepStartEl) stepStartEl.textContent = 'task ready';
          if (stepLinkEl) stepLinkEl.textContent = shortUrl;
          showLink(shortUrl);
          setChip('waiting', 'vplink task');

          const ok = await waitForCompletion(token, task.expiresInSec);
          if (!ok) throw new Error('VPLink task not completed before it expired - press Attach to start a new one');

          appendLog('t-ok', '✓ vplink     task verified');
          setStep('link', 'done');
          setStep('verify', 'done');
          if (stepVerifyEl) stepVerifyEl.textContent = 'verified ✓';
          if (taskHintEl) taskHintEl.textContent = 'Verified ✓ — VPS attach ho raha hai…';

          const r = await tryAttach(token);
          if (!r.data) throw (r.error || new Error('task no longer valid - press Attach again'));
          attached = r.data;
        }

        if (attached && attached.already) {
          if (modalTitle) modalTitle.textContent = `VPS already attached — node ${attached.id || ''}`;
          if (taskDoneEl) taskDoneEl.hidden = false;
          return;
        }

        renderAttached(attached);
      } catch (err) {
        const d = err && err.data;
        if (d && d.output) {
          String(d.output).split(/\r?\n/).forEach((line) => {
            if (line.trim()) appendLog('t-out', line);
          });
        }
        const bad = modal && modal.querySelector('.task-steps li.active');
        if (bad) { bad.classList.remove('active'); bad.classList.add('error'); }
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
