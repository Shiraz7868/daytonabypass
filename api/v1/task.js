/*
 * Vercel serverless proxy for the VPLink task gate (runs server-side -> bridge IP:port).
 *   POST /api/v1/task?action=start           body { ssh }      -> bridge POST /v1/task/start
 *   GET  /api/v1/task?action=status&token=…                    -> bridge GET  /v1/task/status?token=…
 *   POST /api/v1/task?action=complete        body { token }    -> bridge POST /v1/task/complete
 */

const UPSTREAM = process.env.BRIDGE_UPSTREAM || 'http://78.154.103.29:15186';

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const action = String((req.query && req.query.action) || '').toLowerCase();

  try {
    let target;
    let init;

    if (action === 'status') {
      if (req.method !== 'GET') {
        res.status(405).json({ error: 'GET only for status' });
        return;
      }
      const token = encodeURIComponent(String((req.query && req.query.token) || ''));
      target = `${UPSTREAM}/v1/task/status?token=${token}`;
      init = { method: 'GET', headers: { Accept: 'application/json' } };
    } else if (action === 'start' || action === 'complete') {
      if (req.method !== 'POST') {
        res.status(405).json({ error: 'POST only' });
        return;
      }
      target = `${UPSTREAM}/v1/task/${action}`;
      const body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
      init = {
        method: 'POST',
        headers: {
          'Authorization': req.headers.authorization || '',
          'Content-Type': 'application/json',
        },
        body,
      };
    } else {
      res.status(400).json({ error: 'action must be start, status or complete' });
      return;
    }

    const r = await fetch(target, init);
    const text = await r.text();
    res.status(r.status);
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/json');
    res.send(text);
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: `bridge unreachable from edge: ${err && err.message ? err.message : 'unknown'}`,
    });
  }
};
