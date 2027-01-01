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

    const hasOpener = openerAlive();

    if (hasOpener) {
      line('t-ok', '\u2192 attach     starting on your attach page - nothing to press');
      if (titleEl) titleEl.textContent = 'Task verified - attaching now';
      if (subEl) subEl.textContent = 'Your VPS attaches and the unlimited keepalive arms by itself. This tab closes on its own - no need to go back.';
      if (backBtn) {
        backBtn.textContent = 'Close this tab';
        backBtn.setAttribute('href', '#');
        backBtn.addEventListener('click', (e) => {
          e.preventDefault();
          if (!goBack()) {
            if (backHint) backHint.textContent = 'Close this tab - the attach is running on your attach page.';
          }
        });
      }
      if (backHint) backHint.textContent = 'Closing this tab\u2026';
      if (box) box.hidden = false;
      setChip('online', 'verified');

      /* The tab was opened by the attach page, so the browser lets it close itself. */
      await wait(1200);
      goBack();
      await wait(400);
      if (!window.closed && backHint) {
        backHint.textContent = 'The browser did not close the tab - the attach is running on your attach page, you can close this tab.';
      }
      return;
    }

    /* Plain tab: no attach page waiting - open the attach page with the verified task. */
    line('t-ok', '\u2192 verified   opening your attach page');
    if (titleEl) titleEl.textContent = 'Task verified - opening your attach page';
    if (subEl) subEl.textContent = 'Your attach page opens by itself and attaches the VPS + unlimited keepalive.';
    if (urlEl) urlEl.textContent = personalLink;
    if (backBtn) backBtn.setAttribute('href', personalLink);
    if (box) box.hidden = false;
    setChip('online', 'verified');

    let left = 3;
    if (backHint) backHint.textContent = `Opening\u2026 ${left}s`;
    const timer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(timer);
        location.href = personalLink;
        return;
      }
      if (backHint) backHint.textContent = `Opening\u2026 ${left}s`;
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
