/* ==========================================================================
   Dayzero — VPLink task landing page (destination of the VPLink short link)

   task.html?t=<token>  ->  POST /v1/task?action=complete { token }
   ->  tells the attach page: postMessage('dz-completed') to window.opener (popup flow)
       + BroadcastChannel + localStorage (cross-tab flow)
   ->  shows "Go back to your old page":
         popup window  -> closes itself, the attach page continues by itself
         plain tab     -> button/link back to the attach page with ?t=<token>
   ========================================================================== */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const cfg = window.DAYZERO_CONFIG || {};
  const log = $('#taskLog');
  const chip = $('#taskState');
  const box = $('#taskLink');
  const backBtn = $('#taskBack');
  const backHint = $('#taskBackHint');
  const titleEl = $('#taskTitle');
  const subEl = $('#taskSub');
  const urlEl = $('#taskUrl');
  const yearEl = $('#year');

  const token = (new URLSearchParams(location.search).get('t') || '').trim();

  const setChip = (state, text) => {
    if (!chip) return;
    chip.dataset.state = state;
    chip.textContent = text;
  };

  const line = (cls, text) => {
    if (!log) return;
    const s = document.createElement('span');
    s.className = `t-line ${cls}`;
    s.textContent = text;
    log.appendChild(s);
    log.scrollTop = log.scrollHeight;
  };

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const bases = [cfg.apiBase, cfg.apiBaseFallback]
    .filter(Boolean)
    .map((b) => String(b).replace(/\/+$/, ''));
  const ordered = location.protocol === 'https:' ? bases : bases.slice().reverse();

  const personalLink = `${location.origin}/attach.html?t=${encodeURIComponent(token)}`;

  const openerAlive = () => {
    try { return !!(window.opener && !window.opener.closed); } catch (e) { return false; }
  };

  const tellOpener = (msg) => {
    try {
      if (openerAlive()) window.opener.postMessage(msg, '*');
    } catch (e) { /* cross-origin or gone */ }
  };

  const broadcastDone = () => {
    tellOpener({ type: 'dz-completed', token });
    try {
      if ('BroadcastChannel' in window) {
        const bc = new BroadcastChannel('dayzero-vplink');
        bc.postMessage({ type: 'completed', token });
        setTimeout(() => { try { bc.close(); } catch (e) { /* ignore */ } }, 1500);
      }
    } catch (e) { /* ignore */ }
    try {
      localStorage.setItem('dz_vplink_done', JSON.stringify({ token, ts: Date.now() }));
    } catch (e) { /* private mode */ }
  };

  const goBack = () => {
    /* popup window (opened by the attach page): focus it and close this one */
    try {
      if (openerAlive()) {
        try { window.opener.focus(); } catch (e) { /* focus blocked */ }
        window.close();
        if (window.closed) return true;
      }
    } catch (e) { /* ignore */ }
    return false;
  };

  const completeTask = async () => {
    log.innerHTML = '';
    line('t-out', `→ token      ${token.slice(0, 8)}…`);
    line('t-dim', '→ bridge     verifying task');
    setChip('connecting', 'verifying');

    let res = null;
    let data = null;
    let lastErr = null;
    const ATTEMPTS = 3;

    for (const base of ordered) {
      for (let attempt = 1; attempt <= ATTEMPTS && !res; attempt += 1) {
        try {
          const headers = { 'Content-Type': 'application/json' };
          if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
          const r = await fetch(`${base}/v1/task?action=complete`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ token }),
          });
          const ct = r.headers.get('content-type') || '';
          if (!ct.includes('application/json')) throw new Error(`bridge replied ${r.status} via proxy`);
          res = r;
          data = await r.json().catch(() => ({}));
        } catch (err) {
          lastErr = err;
          if (attempt < ATTEMPTS) await wait(700 * attempt);
        }
      }
      if (res) break;
    }

    if (!res) {
      throw new Error(`${lastErr && lastErr.message ? lastErr.message : 'network error'} — bridge unreachable`);
    }
    if (!res.ok) {
      throw new Error((data && data.error) || `http ${res.status}`);
    }

    line('t-ok', '✓ vplink     task verified');
    broadcastDone();

    const inPopup = openerAlive();

    if (inPopup) {
      line('t-ok', '✓ old page   attach page is open — the attach is starting there');
      if (titleEl) titleEl.textContent = 'Task verified — go back to your old page';
      if (subEl) subEl.textContent = 'Your attach page is open. This window is closing itself — your VPS attaches there.';
      if (backBtn) {
        backBtn.textContent = 'Go back to your old page';
        backBtn.setAttribute('href', '#');
        backBtn.addEventListener('click', (e) => {
          e.preventDefault();
          if (!goBack()) {
            if (backHint) backHint.textContent = 'Close this window — the attach is running on your attach page.';
          }
        });
      }
      if (backHint) backHint.textContent = 'Closing this window…';
      if (box) box.hidden = false;
      setChip('online', 'verified');

      /* The popup was opened by the attach page, so the browser lets it close itself. */
      await wait(1200);
      goBack();
      await wait(400);
      if (!window.closed && backHint) {
        backHint.textContent = 'The browser did not close the window — press "Go back to your old page" or close this tab.';
      }
      return;
    }

    /* Plain tab: no attach page waiting — hand over the personal link. */
    line('t-ok', '✓ verified   personal attach link ready');
    if (titleEl) titleEl.textContent = 'Task verified — open your attach page';
    if (subEl) subEl.textContent = 'Your attach page opens — paste your Daytona SSH line there and press Attach, the VPS attaches.';
    if (urlEl) urlEl.textContent = personalLink;
    if (backBtn) backBtn.setAttribute('href', personalLink);
    if (box) box.hidden = false;
    setChip('online', 'verified');

    let left = 5;
    if (backHint) backHint.textContent = `Going back… ${left}s`;
    const timer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(timer);
        location.href = personalLink;
        return;
      }
      if (backHint) backHint.textContent = `Going back… ${left}s`;
    }, 1000);
    if (backBtn) {
      backBtn.addEventListener('click', (e) => {
        e.preventDefault();
        clearInterval(timer);
        location.href = personalLink;
      });
    }
  };

  if (!token) {
    if (log) log.innerHTML = '';
    line('t-err', '✗ task token missing — start a VPLink task from the attach page.');
    line('t-dim', '→ go back to attach.html and press Attach with your SSH line.');
    setChip('error', 'failed');
  } else {
    completeTask().catch((err) => {
      line('t-err', `✗ ${err && err.message ? err.message : 'task failed'}`);
      line('t-dim', '→ if the link expired, start a new task from the attach page.');
      setChip('error', 'failed');
    });
  }

  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
})();
