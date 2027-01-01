/* ==========================================================================
   Dayzero — attach page behaviour (own Daytona API key + one Daytona SSH line + VPLink popup window)

   Flow A (default - zero clicks):
     Attach click -> window.open('taskpop.html') synchronously (a new TAB in this window)
       tab: POST /v1/task?action=start -> { token, shortUrl } -> postMessage 'dz-task' to this page
       tab: opens shortUrl by itself -> vplink.in -> task.html?t=<token> -> POST /v1/task?action=complete
            -> tells this page -> the tab closes itself
     this page: GET /v1/task?action=status every 2.5s -> completed -> POST /v1/attach { ssh, task }
                -> terminal shows attach output + keepalive armed in vps (unlimited)
   Flow B (?t=<token>, personal link): the task is already verified -> attach straight away.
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
          if (s.y < -4) { s.y = h + 4; s.x = Math.random() * w; }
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
      resizeTimer = setTimeout(() => { build(); if (prefersReduced) draw(); }, 150);
    });

    window.addEventListener('pagehide', () => cancelAnimationFrame(raf), { once: true });
  }

  /* ------------------------------------------------------------ attach form */
  const cfg = window.DAYZERO_CONFIG || {};
  const form = $('#attachForm');
  const log = $('#attachLog');
  const chip = $('#nodeState');
  const submitBtn = $('#attachBtn');

  const appendLog = (cls, text) => {
    if (!log) return;
    const s = document.createElement('span');
    s.className = `t-line ${cls}`;
    s.textContent = text;
    log.appendChild(s);
    log.scrollTop = log.scrollHeight;
  };

  const setChip = (state, text) => {
    if (!chip) return;
    chip.dataset.state = state;
    chip.textContent = text;
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, prefersReduced ? 0 : ms));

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

  /* Keepalive label from the bridge payload: steps [60, 240] -> "4:00 + 1:00". */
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

  /* Optional pre-fill from config.js - apiKey is empty by default, every user pastes their own Daytona key. */
  const apiKeyInput = $('#apiKey');
  if (apiKeyInput && !apiKeyInput.value && cfg.apiKey) {
    apiKeyInput.value = cfg.apiKey;
    apiKeyInput.setAttribute('value', cfg.apiKey);
  }

  if (urlToken && log) {
    log.innerHTML = '';
    appendLog('t-ok', '✓ vplink     personal link · task verified');
    appendLog('t-out', '→ ready      paste your Daytona SSH line and press "Attach VPS"');
    setChip('idle', 'unlocked');
  }

  if (!form || !log) {
    const y = $('#year');
    if (y) y.textContent = String(new Date().getFullYear());
    return;
  }

  /* ------------------------------------------------------------ run state */
  const state = {
    rid: 0,
    ssh: '',
    apiKey: '',
    token: '',
    shortUrl: '',
    expiresInSec: 1800,
    attaching: false,
    attached: false,
  };
  let popup = null;

  const originTarget = () => (location.origin && location.origin !== 'null' ? location.origin : '*');

  const setBusy = (busy) => {
    if (!submitBtn) return;
    submitBtn.disabled = busy;
    submitBtn.innerHTML = busy
      ? 'Wait.'
      : 'Attach VPS <svg class="btn-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  };

  /* ------------------------------------------------------- api transport */
  const basesFor = () => {
    const bases = [cfg.apiBase, cfg.apiBaseFallback]
      .filter(Boolean)
      .map((b) => String(b).replace(/\/+$/, ''));
    return location.protocol === 'https:' ? bases : bases.slice().reverse();
  };

  const callApi = async (apiKey, path, opts = {}) => {
    const { method = 'POST', body = null, auth = true, label = 'bridge', quiet = false } = opts;
    const ordered = basesFor();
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
          /* 502/503/504 = proxy could not reach the bridge (restart blip) - retry, don't fail */
          const gateway = !!(err && err.http && (err.status === 502 || err.status === 503 || err.status === 504));
          if (err && err.http && !gateway) throw err;
          if (attempt < ATTEMPTS) {
            if (!quiet) appendLog('t-dim', `  ${label} retry ${attempt}/${ATTEMPTS - 1} · ${err && err.message ? err.message : 'network error'}`);
            await sleep(700 * attempt);
          }
        }
      }
    }
    throw new Error(`${lastErr && lastErr.message ? lastErr.message : 'network error'} - retried ${ATTEMPTS}x on every endpoint, bridge unreachable`);
  };

  /* --------------------------------------------------------- popup window */
  const openTaskWindow = () => {
    /* No window-features string -> the browser opens a normal NEW TAB in this window
       instead of a popup window (popups get blocked or lost behind the browser). */
    return window.open('taskpop.html?v=16', 'dayzeroTask');
  };

  const sendPayload = () => {
    if (!state.ssh || !state.apiKey) return;
    if (!popup || popup.closed) return;
    try {
      popup.postMessage({
        type: 'dz-start',
        ssh: state.ssh,
        apiKey: state.apiKey,
        apiBase: cfg.apiBase,
        apiBaseFallback: cfg.apiBaseFallback,
      }, originTarget());
    } catch (e) { /* popup navigated away / blocked */ }
  };

  const launchPopup = () => {
    const rid = state.rid;
    popup = null;
    try {
      popup = openTaskWindow();
    } catch (err) {
      popup = null;
      appendLog('t-dim', `  task tab error: ${err && err.message ? err.message : err}`);
    }
    if (!popup || popup.closed) {
      appendLog('t-out', '\u2192 task tab   blocked by the browser - opening the task page in this tab');
      location.href = 'taskpop.html?mode=tab&v=16';
      return;
    }
    appendLog('t-out', '\u2192 task tab   VPLink task tab opened - press Start task');
    appendLog('t-dim', '  press "Start task" in the new tab \u2192 task completes \u2192 attach starts automatically');
    let ticks = 0;
    const tick = setInterval(() => {
      if (state.rid !== rid || state.token || state.attached) { clearInterval(tick); return; }
      ticks += 1;
      try {
        if (popup && popup.closed) {
          clearInterval(tick);
          appendLog('t-dim', '  task tab closed with no reply - press Attach again');
          setChip('error', 'failed');
          setBusy(false);
          return;
        }
      } catch (e) { /* popup gone */ }
      if (ticks >= 20) {
        clearInterval(tick);
        appendLog('t-dim', '  no reply from the task tab - if it was closed, press Attach again');
      }
    }, 1000);
  };

  /* --------------------------------------------------------- attach result */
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
      appendLog('t-dim', '  keepalive not armed · bridge has no sandbox key');
    }

    setChip('online', 'node online');
    setBusy(false);
    state.attached = true;
  };

  const attachNow = async () => {
    if (state.attaching || state.attached) return;
    state.attaching = true;
    appendLog('t-ok', '✓ vplink     task verified');
    appendLog('t-dim', '→ bridge     attaching ssh');
    setChip('connecting', 'attaching');
    try {
      const data = await callApi(state.apiKey, '/v1/attach', { body: { ssh: state.ssh, task: state.token } });
      renderAttached(data);
    } catch (err) {
      const apiErr = (err && err.data && err.data.error) || '';
      if (err && err.http && /already used/i.test(apiErr)) {
        state.attached = true;
        appendLog('t-ok', '✓ attached · this task was already attached');
        setChip('online', 'node online');
        setBusy(false);
        return;
      }
      if (err && err.data && err.data.output) {
        String(err.data.output).split(/\r?\n/).forEach((line) => { if (line.trim()) appendLog('t-out', line); });
      }
      appendLog('t-err', `✗ ${err && err.message ? err.message : 'attach failed'}`);
      setChip('error', 'failed');
      setBusy(false);
    } finally {
      state.attaching = false;
    }
  };

  /* ------------------------------------------------------- status polling */
  const pollTask = async (rid) => {
    const deadline = Date.now() + Math.min(Math.max(60, state.expiresInSec), 2400) * 1000;
    let ticks = 0;
    while (state.rid === rid && !state.attaching && !state.attached && Date.now() < deadline) {
      await sleep(2500);
      if (state.rid !== rid || state.attaching || state.attached) return;
      ticks += 1;
      let st = null;
      try {
        st = await callApi(state.apiKey, `/v1/task?action=status&token=${encodeURIComponent(state.token)}`, { method: 'GET', auth: false, label: 'task', quiet: true });
      } catch (err) {
        if (err && err.http && (err.status === 404 || err.status === 410)) {
          appendLog('t-err', '✗ task link expired — press Attach again');
          setChip('error', 'expired');
          setBusy(false);
          return;
        }
      }
      if (st && st.status === 'completed') { await attachNow(); return; }
      if (st && st.status === 'used') {
        state.attached = true;
        appendLog('t-ok', `✓ attached · node ${st.nodeId || ''} (task already used)`.replace(' · node  ', ''));
        setChip('online', 'node online');
        setBusy(false);
        return;
      }
      if (ticks % 6 === 0) {
        const left = Math.max(0, Math.round((deadline - Date.now()) / 1000));
        appendLog('t-dim', `  waiting for VPLink task — ${left}s left`);
      }
    }
  };

  const onTask = (d) => {
    state.token = String(d.token || '');
    state.shortUrl = String(d.shortUrl || '');
    state.expiresInSec = Number(d.expiresInSec) || 1800;
    appendLog('t-ok', '✓ vplink     task created');
    if (state.shortUrl) appendLog('t-out', `  ${state.shortUrl}`);
    setChip('waiting', 'vplink task');
    const rid = state.rid;
    pollTask(rid);
  };

  /* Messages from the popup window (taskpop.html) */
  window.addEventListener('message', (e) => {
    const d = (e && e.data) || {};
    if (!d || typeof d !== 'object') return;
    if (d.type === 'dz-ready') { sendPayload(); return; }
    if (d.type === 'dz-task' && d.token) { onTask(d); return; }
    if (d.type === 'dz-completed' && d.token && d.token === state.token) { attachNow(); return; }
    if (d.type === 'dz-failed') {
      appendLog('t-err', `\u2717 ${d.error || 'task failed'}`);
      setChip('error', 'failed');
      setBusy(false);
      return;
    }
  });

  /* Cross-tab ping (task.html in another tab / popup) */
  try {
    if ('BroadcastChannel' in window) {
      const bc = new BroadcastChannel('dayzero-vplink');
      bc.onmessage = (ev) => {
        const d = ev.data || {};
        if (d.type === 'completed' && d.token && d.token === state.token) attachNow();
      };
    }
  } catch (e) { /* old browser */ }

  window.addEventListener('storage', (e) => {
    if (e.key !== 'dz_vplink_done' || !e.newValue) return;
    try {
      const d = JSON.parse(e.newValue);
      if (d && d.token && d.token === state.token) attachNow();
    } catch (err) { /* ignore */ }
  });

  /* ---------------------------------------------------------- submit flow */
  form.addEventListener('submit', (e) => {
    e.preventDefault();

    const apiKey = ($('#apiKey') && $('#apiKey').value || '').trim();
    const ssh = ($('#sshLine') && $('#sshLine').value || '').trim().replace(/\s+/g, ' ');

    log.innerHTML = '';
    state.rid += 1;
    const rid = state.rid;
    state.ssh = ssh;
    state.apiKey = apiKey;
    state.token = '';
    state.shortUrl = '';
    state.attaching = false;
    state.attached = false;

    if (!apiKey) {
      appendLog('t-err', '✗ Daytona API key is required');
      setChip('error', 'failed');
      return;
    }
    if (!ssh) {
      appendLog('t-err', '✗ Daytona SSH line is required');
      setChip('error', 'failed');
      return;
    }
    if (!/^ssh\s+/i.test(ssh) && !ssh.includes('@')) {
      appendLog('t-err', '✗ paste the full ssh one-liner - ssh -p 2222 sbx_...#....@ssh.pdx-1.us-west.daytona.com');
      setChip('error', 'failed');
      return;
    }

    appendLog('t-ok', '✓ daytona api key accepted');
    appendLog('t-out', `→ ssh line   ${describe(ssh) || 'parsed'}`);

    /* Persist the payload so the popup (and the same-tab fallback) can read it. */
    try {
      localStorage.setItem('dz_task_payload', JSON.stringify({
        ssh, apiKey,
        apiBase: cfg.apiBase,
        apiBaseFallback: cfg.apiBaseFallback,
        ts: Date.now(),
      }));
      localStorage.removeItem('dz_vplink_done');
    } catch (err) { /* private mode */ }

    setBusy(true);
    setChip('connecting', 'waiting');

    /* ---- Flow B: personal link from task.html — task already verified ---- */
    if (urlToken) {
      appendLog('t-dim', '→ task       personal link check…');
      callApi(apiKey, `/v1/task?action=status&token=${encodeURIComponent(urlToken)}`, { method: 'GET', auth: false, label: 'task' })
        .then((st) => {
          if (state.rid !== rid) return;
          if (st && st.status === 'completed') {
            state.token = urlToken;
            attachNow();
            return;
          }
          if (st && st.status === 'used') {
            state.attached = true;
            appendLog('t-ok', `✓ attached · node ${st.nodeId || ''} (task already used)`);
            setChip('online', 'node online');
            setBusy(false);
            return;
          }
          appendLog('t-dim', '  task still pending — opening the task page in this tab');
          location.href = 'taskpop.html?mode=tab&v=16';
        })
        .catch(() => {
          if (state.rid !== rid) return;
          appendLog('t-dim', '  task check failed — opening the task page in this tab');
          location.href = 'taskpop.html?mode=tab&v=16';
        });
      return;
    }

    /* ---- Flow A: popup window with the VPLink task steps ---- */
    try {
      launchPopup();
    } catch (err) {
      appendLog('t-dim', `  task tab failed: ${err && err.message ? err.message : err}`);
      setChip('error', 'failed');
    } finally {
      setBusy(false);
    }
  });

  /* Personal-link flow (?t=<token>) = task already verified: reuse the saved key + ssh
     line from localStorage and attach by itself - nothing to retype, nothing to press. */
  if (urlToken && form) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem('dz_task_payload') || 'null'); } catch (err) { saved = null; }
    const fresh = saved && saved.ssh && saved.apiKey && (Date.now() - Number(saved.ts || 0)) < 15 * 60 * 1000;
    if (fresh) {
      const ki = $('#apiKey');
      const si = $('#sshLine');
      if (ki) ki.value = saved.apiKey;
      if (si) si.value = saved.ssh;
      appendLog('t-dim', '  saved key + ssh line found - attaching by itself');
      setTimeout(() => {
        try { form.requestSubmit(); } catch (err) {
          try { form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true })); } catch (e2) { /* ignore */ }
        }
      }, 300);
    }
  }
  /* ------------------------------------------------------------------- year */
  const yearEl = $('#year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
})();
