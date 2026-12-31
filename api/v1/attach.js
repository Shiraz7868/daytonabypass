/*
 * Vercel serverless proxy: browser -> /api/v1/attach -> Wispbyte bridge (direct IP:port).
 * Runs server-side, so there is no browser CORS, no mixed-content and no CDN bot challenge
 * between the Vercel page and the bridge.
 */

const UPSTREAM = process.env.BRIDGE_UPSTREAM || 'http://78.154.103.29:15186';

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'POST only' });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
    const r = await fetch(`${UPSTREAM}/v1/attach`, {
      method: 'POST',
      headers: {
        'Authorization': req.headers.authorization || '',
        'Content-Type': 'application/json',
      },
      body,
    });
    const text = await r.text();
    res.status(r.status);
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/json');
    res.send(text);
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: `bridge unreachable from edge: ${err && err.message ? err.message : 'unknown'}`,
      exitCode: null,
      output: '',
    });
  }
};
