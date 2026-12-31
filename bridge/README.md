# Dayzero bridge — zero-config Wispbyte server

Upload 4 files to the server root, press Start. Nothing else to configure.

| File | What |
|------|------|
| `index.js` | Express server: `POST /v1/attach` (+ nodes list/status/delete, `/health`) |
| `attach.sh` | One-shot script executed over SSH (bridge fills the placeholder with `attachCommand`) |
| `package.json` | Dependencies `express`, `cors`, `ssh2` — Wispbyte's default start command runs `npm install` when this file exists |
| `config.json` | Preset values: `apiKey`, `attachCommand`, `timeoutMs`, `allowedOrigin` |

## Setup on Wispbyte (no env vars needed)

1. Create a **Node.js** server (no databases). Image `nodejs_19` is fine.
2. **Files** → upload `index.js`, `attach.sh`, `package.json`, `config.json` into the server root.
3. Leave the default **Startup command** as it is — it runs `npm install` (because `package.json` exists)
   and then `node /home/container/index.js`.
4. Press **Start**. Console should show:
   ```
   [dayzero] bridge listening on :XXXX
   [dayzero] config: config.json loaded
   [dayzero] api keys configured: 1
   [dayzero] attach command configured: yes
   ```
5. Open `http://<server-url>:<port>/health` → `{"ok":true,"service":"dayzero-bridge","nodes":0}`.
6. Put that base URL in `assets/config.js` → `apiBase`.

## Editing the preset (Files → config.json → Edit)

```json
{
  "apiKey": "dz_live_082016dc43b7039a7de79d1ba25501e4",
  "attachCommand": "echo \"daytona sandbox: $(hostname) · $(whoami)\" && uname -sr",
  "timeoutMs": 180000,
  "allowedOrigin": "*"
}
```

- `apiKey` — matches `assets/config.js` `apiKey` (pre-filled on the Attach page).
- `attachCommand` — **paste your 5-minute attach command here (one line, `&&`-joined)**. It runs once
  inside the Daytona SSH session via `bash -lc`; exit 0 = success.
- `timeoutMs` — remote command timeout (default 180000).
- `allowedOrigin` — `*` allows any site to call the bridge (fine for this use).

Env vars (`API_KEY`, `ATTACH_COMMAND`, `PORT`, `ALLOWED_ORIGIN`, `ATTACH_TIMEOUT_MS`) still override
`config.json` if you ever set them, but none are required.

## How the SSH line is handled

- Parses `ssh [-p PORT] user@host` (or bare `user@host[:port]`); `-p` defaults to 22.
- Takes the whole username before `@` (sandbox id + `#token`) and connects with **none** auth —
  verified against `ssh.pdx-1.us-west.daytona.com:2222` (`Authenticated using "none"`).
- Runs `attach.sh` once via `bash -s`; output comes back to the site terminal.

## API used by the site

Auth: `Authorization: Bearer <apiKey>` (except `/health`).

- `POST /v1/attach` — body `{ "ssh": "ssh -p 2222 sbx_…#token@ssh.pdx-1.us-west.daytona.com" }`
  → `{ ok, id, status, exitCode, elapsedMs, output }`
- `GET /v1/nodes` · `GET /v1/nodes/:id` · `DELETE /v1/nodes/:id`
- `GET /health`

## Notes

- The SSH line lives in memory for the single call and is never logged or saved.
- `DELETE /v1/nodes/:id` removes the node record only.
- Node records are in memory — a server restart clears the list.
- Wispbyte free tier: log in to `wispbyte.com/client` once every 14 days to keep the server running.
