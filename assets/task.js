/* ==========================================================================
   Dayzero — VPLink task landing page
   task.html?t=<token>  ->  POST /v1/task?action=complete {token}
   ->  broadcasts the completion to the attach page (BroadcastChannel + localStorage)
   ->  "Go back to your page" (closes / redirects to the attach page)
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
  /* https page -> proxy first; file:// or http -> direct endpoint first. */
  const ordered = location.protocol === 'https:' ? bases : bases.slice().reverse();

  const personalLink = `${location.origin}/attach.html?t=${encodeURIComponent(token)}`;

  const broadcastDone = () => {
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
          const r = await fetch(`${base}/v1/task?action=complete`, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${cfg.apiKey || ''}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ token }),
          });
          const ct = r.headers.get('content-type') || '';
          if (!ct.includes('application/json')) {
            throw new Error(`bridge replied ${r.status} via proxy`);
          }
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

    /* Is the attach page still open in another tab? It acks within ~½s. */
    await wait(700);
    let attachTabAlive = false;
    try { attachTabAlive = Boolean(localStorage.getItem('dz_ack_' + token)); } catch (e) { /* ignore */ }

    if (attachTabAlive) {
      line('t-ok', '✓ old page   attach page khula hai — wahan attach khud chal raha hai');
      if (titleEl) titleEl.textContent = 'Task verified — go back to your page';
      if (subEl) subEl.textContent = 'Aapka attach page pehle se khula hai. Us tab pe wapas jao — popup me "Verified" dikhega aur VPS attach ho jayega.';
      if (backHint) backHint.textContent = 'Tab switch karo — wahan attach ho raha hai. Band karna ho to ye tab close kar do.';
    } else {
      line('t-ok', '✓ verified   personal attach link ready');
      if (titleEl) titleEl.textContent = 'Task verified — open your attach page';
      if (subEl) subEl.textContent = 'Attach page khul jayega — wahan apna Daytona SSH line paste karke Attach dabao, VPS attach ho jayega.';
    }

    if (urlEl) urlEl.textContent = personalLink;
    if (backBtn) backBtn.setAttribute('href', personalLink);
    if (box) box.hidden = false;
    setChip('online', 'verified');

    /* "Go back" button: close this tab if the browser allows, else go to the attach page. */
    if (backBtn) {
      backBtn.addEventListener('click', (e) => {
        let closed = false;
        try {
          window.close();
          closed = window.closed;
        } catch (err) { closed = false; }
        if (!closed) {
          /* Not script-closable: navigate this tab to the attach page (task already verified). */
          e.preventDefault();
          location.href = personalLink;
        }
      });
    }

    /* Auto go-back: only when there is no attach tab waiting for this one. */
    if (!attachTabAlive && backBtn) {
      let left = 5;
      if (backHint) backHint.textContent = `Wapas ja rahe hain… ${left}s`;
      const timer = setInterval(() => {
        left -= 1;
        if (left <= 0) {
          clearInterval(timer);
          location.href = personalLink;
          return;
        }
        if (backHint) backHint.textContent = `Wapas ja rahe hain… ${left}s`;
      }, 1000);
      backBtn.addEventListener('click', () => clearInterval(timer));
    }
  };

  if (!token) {
    if (log) log.innerHTML = '';
    line('t-err', '✗ task token missing — attach page se VPLink task start karo.');
    line('t-dim', '→ attach.html par wapas jao aur SSH line ke sath Attach dabao.');
    setChip('error', 'failed');
  } else {
    completeTask().catch((err) => {
      line('t-err', `✗ ${err && err.message ? err.message : 'task failed'}`);
      line('t-dim', '→ link expire ho gaya ho to attach page se naya task start karo.');
      setChip('error', 'failed');
    });
  }

  if (yearEl) yearEl.textContent = String(new Date().getFullYear());
})();
