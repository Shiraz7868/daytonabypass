/* ==========================================================================
   Dayzero — VPLink task popup window
   Opened by attach.html (window.open) right after "Attach VPS".
   1. payload   <- postMessage from the opener, or localStorage dz_task_payload (same-tab fallback)
   2. start     -> POST /v1/task?action=start { ssh }   -> { token, shortUrl, expiresInSec }
   3. informed  -> posts { type: 'dz-task', token, shortUrl } back to the opener (it starts polling)
   4. "Start test" -> navigates THIS window to the shortUrl -> vplink.in -> task.html?t=<token>
      task.html completes the task, says "go back to your old page", closes this window.
      The opener's poll flips to completed and POSTs /v1/attach { ssh, task } by itself.
   ========================================================================== */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const cfg = window.DAYZERO_CONFIG || {};

  const chip = $('#popState');
  const stepsEl = $('#popSteps');
  const step1 = $('#popStep1');
  const step2 = $('#popStep2');
  const step3 = $('#popStep3');
  const startBtn = $('#popStart');
  const urlEl = $('#popUrl');
  const copyBtn = $('#popCopy');
  const hintEl = $('#popHint');
  const backEl = $('#popBack');

  const originTarget = () => (location.origin && location.origin !== 'null' ? location.origin : '*');

  const setChip = (state, text) => {
    if (!chip) return;
    chip.dataset.state = state;
    chip.textContent = text;
  };

  const setStep = (name, state) => {
    if (!stepsEl) return;
    const li = stepsEl.querySelector(`li[data-step="${name}"]`);
    if (!li) return;
    li.classList.remove('active', 'done', 'error');
    if (state) li.classList.add(state);
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const pingOpener = (msg) => {
    try {
      if (window.opener && !window.opener.closed) window.opener.postMessage(msg, '*');
    } catch (e) { /* opener gone */ }
  };

  /* ---------------------------------------------------------------- payload */

  const readStored = () => {
    try {
      const raw = localStorage.getItem('dz_task_payload');
      if (!raw) return null;
      const p = JSON.parse(raw);
      if (!p || !p.ssh || !p.apiKey) return null;
      if (Date.now() - Number(p.ts || 0) > 15 * 60 * 1000) return null;
      return p;
    } catch (e) { return null; }
  };

  let payload = null;
  let started = false;

  window.addEventListener('message', (e) => {
    const d = (e && e.data) || {};
    if (!d || typeof d !== 'object') return;
    if (d.type === 'dz-start' && d.ssh && d.apiKey && !started) {
      payload = {
        ssh: String(d.ssh),
        apiKey: String(d.apiKey),
        apiBase: d.apiBase || cfg.apiBase,
        apiBaseFallback: d.apiBaseFallback || cfg.apiBaseFallback,
      };
      boot();
    }
  });

  /* -------------------------------------------------------------- api calls */

  const buildBases = () => {
    const bases = [payload.apiBase, payload.apiBaseFallback, cfg.apiBase, cfg.apiBaseFallback]
      .filter(Boolean)
      .map((b) => String(b).replace(/\/+$/, ''));
    const uniq = Array.from(new Set(bases));
    return location.protocol === 'https:' ? uniq : uniq.slice().reverse();
  };

  const callApi = async (path, opts = {}) => {
    const { method = 'POST', body = null, auth = true, label = 'bridge' } = opts;
    const bases = buildBases();
    const ATTEMPTS = 3;
    let lastErr = null;
    for (const base of bases) {
      for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
        try {
          const headers = { Accept: 'application/json' };
          if (auth) headers.Authorization = `Bearer ${payload.apiKey}`;
          if (body !== null) headers['Content-Type'] = 'application/json';
          const r = await fetch(`${base}${path}`, {
            method,
            headers,
            body: body === null ? undefined : JSON.stringify(body),
          });
          const ct = r.headers.get('content-type') || '';
          if (!ct.includes('application/json')) throw new Error(`${label} replied ${r.status} via proxy`);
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
          const gateway = !!(err && err.http && (err.status === 502 || err.status === 503 || err.status === 504));
          if (err && err.http && !gateway) throw err;
          if (attempt < ATTEMPTS) await sleep(700 * attempt);
        }
      }
    }
    throw new Error(`${lastErr && lastErr.message ? lastErr.message : 'network error'} — bridge unreachable`);
  };

  /* -------------------------------------------------------------------- start */

  const failPopup = (msg) => {
    setChip('error', 'failed');
    setStep('start', 'error');
    if (hintEl) hintEl.textContent = `✗ ${msg}`;
    if (backEl) backEl.hidden = false;
    pingOpener({ type: 'dz-failed', error: msg });
  };

  let current = { token: '', shortUrl: '', expiresInSec: 1800 };

  const pollHere = async () => {
    /* If the user opens the short link in ANOTHER tab (copy button), this window
       still notices the completion and releases the opener's attach. */
    const deadline = Date.now() + Math.min(Math.max(60, current.expiresInSec), 2400) * 1000;
    while (Date.now() < deadline) {
      await sleep(3000);
      let st = null;
      try {
        st = await callApi(`/v1/task?action=status&token=${encodeURIComponent(current.token)}`, { method: 'GET', auth: false, label: 'task' });
      } catch (err) {
        if (err && err.http && (err.status === 404 || err.status === 410)) return;
        continue;
      }
      if (st && st.status === 'completed') {
        setStep('verify', 'done');
        setChip('online', 'verified');
        if (hintEl) hintEl.textContent = '✓ Verified — your VPS is attaching on the attach page. You can close this tab.';
        if (startBtn) startBtn.hidden = true;
        pingOpener({ type: 'dz-completed', token: current.token });
        return;
      }
      if (st && st.status === 'used') {
        setStep('verify', 'done');
        setChip('online', 'attached');
        if (hintEl) hintEl.textContent = '✓ Task already used — the node is live on your attach page.';
        if (startBtn) startBtn.hidden = true;
        return;
      }
    }
  };

  const boot = async () => {
    if (started) return;
    started = true;

    setStep('start', 'active');
    setChip('connecting', 'starting');
    if (hintEl) hintEl.textContent = 'Creating the VPLink task…';

    let task = null;
    try {
      task = await callApi('/v1/task?action=start', { body: { ssh: payload.ssh } });
    } catch (err) {
      failPopup(err && err.message ? err.message : 'task start failed');
      return;
    }

    const token = String((task && task.token) || '');
    const shortUrl = String((task && task.shortUrl) || '');
    const expiresInSec = Number(task && task.expiresInSec) || 1800;

    if (!token || !shortUrl) { failPopup('bridge did not return a VPLink link'); return; }

    current = { token, shortUrl, expiresInSec };

    /* Tell the opener right away so its terminal shows the link + starts polling. */
    pingOpener({ type: 'dz-task', token, shortUrl, expiresInSec });
    try { localStorage.setItem('dz_task_state', JSON.stringify({ token, shortUrl, ts: Date.now() })); } catch (e) { /* ignore */ }

    setStep('start', 'done');
    setStep('open', 'active');
    if (step1) step1.textContent = 'VPLink link ready';
    if (step2) step2.textContent = 'Opening the link automatically\u2026';
    setChip('waiting', 'opening link');
    if (urlEl) { urlEl.hidden = false; urlEl.textContent = shortUrl; }
    if (copyBtn) copyBtn.hidden = false;
    if (startBtn) {
      /* hidden fallback only - shown if the automatic jump did not happen */
      startBtn.setAttribute('href', shortUrl);
      startBtn.addEventListener('click', (e) => {
        e.preventDefault();
        location.href = shortUrl;
      });
      setTimeout(() => { startBtn.hidden = false; }, 6000);
    }
    if (hintEl) hintEl.textContent = 'The link opens by itself - verifying\u2026 nothing to press.';

    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(shortUrl);
          copyBtn.textContent = 'Copied';
          setTimeout(() => { copyBtn.textContent = 'Copy link'; }, 1600);
        } catch (e) {
          copyBtn.textContent = 'Copy failed - select the link';
        }
      });
    }

    pollHere();

    /* No "Start test" click: open the VPLink link ourselves right away. */
    setTimeout(() => { location.href = shortUrl; }, 700);
  };

  /* ---------------------------------------------------------------- bootstrap */

  /* 1) payload written by attach.html right before window.open (same origin) */
  const stored = readStored();
  if (stored) {
    payload = stored;
    boot();
  } else if (window.opener && !window.opener.closed) {
    /* 2) ask the opener for the payload (dz-ready handshake) */
    pingOpener({ type: 'dz-ready' });
    let tries = 0;
    const ask = setInterval(() => {
      if (started) { clearInterval(ask); return; }
      tries += 1;
      if (tries > 6) {
        clearInterval(ask);
        failPopup('no SSH line from the attach page — go back to the attach page and press Attach again');
        return;
      }
      pingOpener({ type: 'dz-ready' });
    }, 600);
  } else {
    failPopup('this page opens from the attach page — go there and press Attach');
  }
})();
