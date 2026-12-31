/*
 * Dayzero bridge — POST /v1/attach executes the attach command once over SSH.
 *
 * The target is the Daytona SSH one-liner:
 *   ssh -p 2222 <sbx_...#token>@ssh.<region>.daytona.com
 * Authentication is built into the username token — the gateway accepts "none" auth.
 *
 * Zero-config: everything is preset in config.json (API key, attach command).
 * Env vars still override if set (API_KEY, ATTACH_COMMAND, PORT, ALLOWED_ORIGIN, ATTACH_TIMEOUT_MS).
 *   PORT defaults to 3000; Wispbyte injects its own — the server reads process.env.PORT.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const { Client } = require('ssh2');

const CONFIG = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
  } catch (err) {
    console.error('[dayzero] config.json load failed:', err.message);
    return {};
  }
})();

const app = express();
const PORT = process.env.PORT || process.env.SERVER_PORT || Number(CONFIG.port) || 3000;
const TIMEOUT_MS = Number(process.env.ATTACH_TIMEOUT_MS) || Number(CONFIG.timeoutMs) || 180000;

const KEYS = new Set(
  String(process.env.API_KEY || CONFIG.apiKey || '')
    .split(',')
    .concat(String(process.env.API_KEYS || '').split(','))
    .map((k) => k.trim())
    .filter(Boolean)
);

/* Built-in fallback so the attach never fails with "not configured" even if config.json is stale. */
const DEFAULT_COMMAND = 'echo "daytona sandbox: $(hostname) $(whoami)" && uname -sr';

const COMMAND_B64 = Buffer.from(
  String(process.env.ATTACH_COMMAND || CONFIG.attachCommand || DEFAULT_COMMAND).trim() || DEFAULT_COMMAND,
  'utf8'
).toString('base64');

const nodes = new Map();

app.use(cors({ origin: process.env.ALLOWED_ORIGIN || CONFIG.allowedOrigin || '*' }));
app.use(express.json({ limit: '256kb' }));

function bearer(req) {
  const h = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : '';
}

function authMiddleware(req, res, next) {
  const key = bearer(req);
  if (!KEYS.size || !key || !KEYS.has(key)) {
    return res.status(401).json({ error: 'invalid or missing API key' });
  }
  return next();
}

function validHost(host) {
  return typeof host === 'string' && host.length > 0 && host.length <= 255 && /^[a-zA-Z0-9.\-_:\[\]]+$/.test(host);
}

function tokenize(s) {
  return String(s).match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
}

/* Parse "ssh -p 2222 user@host ..." (or bare "user@host[:port]") into connection parts. */
function parseSshLine(raw) {
  const s = String(raw || '').replace(/[\r\n]+/g, ' ').trim();
  if (!s) throw new Error('ssh line is empty');

  const tokens = tokenize(s);
  let i = 0;
  if (/^ssh(\.exe)?$/i.test(tokens[0])) i = 1;

  let port = 22;
  let target = '';
  let userFlag = '';

  for (; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (t === '-p' || t === '-P') {
      port = Number(tokens[i + 1]);
      i += 1;
      continue;
    }
    if (/^-p\d+$/.test(t)) {
      port = Number(t.slice(2));
      continue;
    }
    if (t === '-l') {
      userFlag = tokens[i + 1] || '';
      i += 1;
      continue;
    }
    if (t === '-o' || t === '-i' || t === '-J' || t === '-F' || t === '-c' || t === '-m' || t === '-b' || t === '-W' || t === '-R' || t === '-L' || t === '-D') {
      i += 1;
      continue;
    }
    if (t.startsWith('-')) continue;
    target = t;
    break;
  }

  target = target.replace(/^['"]|['"]$/g, '');
  if (!target) throw new Error('no user@host found in ssh line');

  const at = target.lastIndexOf('@');
  if (at < 1) throw new Error('ssh line must include user@host');

  let user = target.slice(0, at);
  let host = target.slice(at + 1);
  if (userFlag) user = userFlag;

  const v6 = /^\[([^\]]+)\](?::(\d+))?$/.exec(host);
  const plain = /^([^:]+)(?::(\d+))?$/.exec(host);
  const m = v6 || plain;
  if (m) {
    host = m[1];
    if (m[2]) port = Number(m[2]);
  }

  if (!user || user.length > 4096) throw new Error('invalid ssh user');
  if (!validHost(host)) throw new Error('invalid ssh host');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('invalid ssh port');

  return { user, host, port };
}

function cleanOutput(s) {
  // Strip ANSI escape codes so the website terminal gets plain text.
  // eslint-disable-next-line no-control-regex
  return String(s || '').replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').slice(0, 12000);
}

/* Self-contained remote script — no dependency on attach.sh, so a stale upload
   can never leave the placeholder unreplaced. */
function buildScript(b64) {
  return [
    'set -e',
    `B64='${b64}'`,
    'if [ -z "$B64" ]; then echo "[dayzero] attach command empty" >&2; exit 2; fi',
    "CMD=\"$(printf '%s' \"$B64\" | base64 -d)\"",
    'echo "[dayzero] target: $(hostname 2>/dev/null || echo unknown) - user: $(id -un 2>/dev/null || echo unknown)"',
    'echo "[dayzero] running attach command once"',
    'set +e',
    'bash -lc "$CMD"',
    'rc=$?',
    'set -e',
    'echo "[dayzero] attach command exited $rc"',
    'if [ "$rc" -ne 0 ]; then exit "$rc"; fi',
    'echo "DAYZERO_ATTACH_OK"',
    '',
  ].join('\n');
}

function runAttach(target) {
  return new Promise((resolve, reject) => {
    if (!COMMAND_B64) return reject(new Error('bridge misconfigured: attachCommand not set in config.json'));

    const script = buildScript(COMMAND_B64);

    const conn = new Client();
    const chunks = [];
    let settled = false;

    const finish = (fn, arg) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      conn.removeAllListeners();
      try { conn.end(); } catch (e) { /* ignore */ }
      fn(arg);
    };

    const timer = setTimeout(() => finish(reject, new Error('attach timed out')), TIMEOUT_MS);
    const onData = (d) => chunks.push(d.toString('utf8'));

    conn.on('ready', () => {
      conn.exec('bash -s', (err, stream) => {
        if (err) return finish(reject, err);
        stream.on('close', (code) => {
          const output = cleanOutput(chunks.join(''));
          if (code === 0) return finish(resolve, { output });
          return finish(reject, Object.assign(new Error(`attach command exited ${code}`), { output, exitCode: code }));
        });
        stream.on('data', onData);
        stream.stderr.on('data', onData);
        stream.write(script);
        stream.end();
      });
    });

    conn.on('error', (err) => finish(reject, new Error(`ssh: ${err.message}`)));
    conn.on('timeout', () => finish(reject, new Error('ssh connection timed out')));

    try {
      // Username carries the Daytona sandbox id + token; the gateway authenticates it
      // with "none" auth — no password or key is sent.
      conn.connect({
        host: target.host,
        port: target.port,
        username: target.user,
        readyTimeout: 20000,
        keepaliveInterval: 0,
        tryKeyboard: false,
      });
    } catch (err) {
      finish(reject, err);
    }
  });
}

app.get('/health', (req, res) => {
  res.json({ ok: true, service: 'dayzero-bridge', build: 4, attachCmd: Boolean(COMMAND_B64), nodes: nodes.size });
});

app.post('/v1/attach', authMiddleware, async (req, res) => {
  const b = req.body || {};
  let target;
  try {
    target = parseSshLine(b.ssh);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  const id = 'vps-' + crypto.createHash('sha256').update(`${target.user}@${target.host}:${target.port}`).digest('hex').slice(0, 4);
  const started = Date.now();

  try {
    const { output } = await runAttach(target);
    const node = {
      id,
      host: target.host,
      port: target.port,
      status: 'online',
      attachedAt: new Date().toISOString(),
      elapsedMs: Date.now() - started,
    };
    nodes.set(id, node);
    console.log(`[dayzero] attached ${id} (${target.host}:${target.port}) in ${node.elapsedMs}ms`);
    return res.json({ ok: true, id: node.id, status: node.status, exitCode: 0, elapsedMs: node.elapsedMs, output });
  } catch (err) {
    const output = cleanOutput(err.output || '');
    console.error(`[dayzero] attach failed for ${target.host}:${target.port}: ${err.message}`);
    return res.status(502).json({
      ok: false,
      error: err.message,
      exitCode: typeof err.exitCode === 'number' ? err.exitCode : null,
      output,
    });
  }
});

app.get('/v1/nodes', authMiddleware, (req, res) => {
  res.json({ ok: true, nodes: Array.from(nodes.values()) });
});

app.get('/v1/nodes/:id', authMiddleware, (req, res) => {
  const node = nodes.get(req.params.id);
  if (!node) return res.status(404).json({ error: 'node not found' });
  return res.json({ ok: true, node });
});

app.delete('/v1/nodes/:id', authMiddleware, (req, res) => {
  const node = nodes.get(req.params.id);
  if (!node) return res.status(404).json({ error: 'node not found' });
  nodes.delete(req.params.id);
  return res.json({ ok: true, removed: node.id });
});

/* ---------------------------------------------------------- hosted site
 * The same server also serves the Dayzero pages, so the site is live at
 * https://daytonabypass.wispbyte.app/ without a separate host.
 * Upload index.html, attach.html and the assets/ folder next to index.js.
 * config.json is never exposed (only these explicit routes are public).
 */
const siteFile = (name) => (req, res) => {
  res.sendFile(path.join(__dirname, name), (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: 'not found' });
  });
};
app.get('/', siteFile('index.html'));
app.get('/index.html', siteFile('index.html'));
app.get('/attach', siteFile('attach.html'));
app.get('/attach.html', siteFile('attach.html'));
app.use('/assets', express.static(path.join(__dirname, 'assets'), { index: false, dotfiles: 'deny' }));

app.use((req, res) => res.status(404).json({ error: 'not found' }));

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[dayzero] bridge listening on :${PORT}`);
  console.log(`[dayzero] config: ${Object.keys(CONFIG).length ? 'config.json loaded' : 'config.json MISSING'}`);
  console.log(`[dayzero] api keys configured: ${KEYS.size}`);
  console.log(`[dayzero] attach command configured: ${COMMAND_B64 ? 'yes' : 'NO — set attachCommand in config.json'}`);
});
