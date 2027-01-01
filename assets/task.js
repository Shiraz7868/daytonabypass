/* ==========================================================================
   Dayzero — VPLink task landing page
   task.html?t=<token>  ->  POST /api/v1/task?action=complete {token}
   ->  shows the user's personal link: attach.html?t=<token>
   ========================================================================== */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const cfg = window.DAYZERO_CONFIG || {};
  const log = $('#taskLog');
  const chip = $('#taskState');
  const box = $('#taskLink');
  const openBtn = $('#taskOpen');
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

    line('t-ok', '✓ vplink     task complete');
    await wait(150);
    line('t-ok', '✓ unlocked   personal link ready');
    line('t-out', personalLink);

    if (urlEl) urlEl.textContent = personalLink;
    if (openBtn) openBtn.setAttribute('href', personalLink);
    if (box) box.hidden = false;
    setChip('online', 'unlocked');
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
