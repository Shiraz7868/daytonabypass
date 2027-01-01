# Dayzero — Daytona bypass bridge (website UI)

Static, zero-build front end. Hosted on GitHub, deployed on Vercel.
`attach.html` is the Attach VPS page: it asks only for the user's own Daytona API key and the Daytona SSH one-liner,
then POSTs to the bridge when `apiBase` is set in `assets/config.js`.

## Files

```
website/
├── index.html          # landing (hero, how it works, features, faq, cta)
├── attach.html         # Attach VPS page (Daytona API key + Daytona SSH line + live bridge output)
├── task.html           # VPLink task page -> hands out the personal attach link
├── api/v1/attach.js    # Vercel proxy -> bridge /v1/attach
├── api/v1/task.js      # Vercel proxy -> bridge /v1/task (start / status / complete)
├── assets/
│   ├── style.css       # full design system + animations
│   ├── config.js       # runtime config: apiBase (bridge URL)
│   ├── main.js         # landing behaviour
│   ├── task.js         # task.html behaviour (marks the VPLink task complete)
│   └── attach.js       # attach form + VPLink task poll + bridge call
├── bridge/             # Wispbyte server files (index.js, attach.sh, package.json, config.json)
├── vercel.json         # security + cache headers
└── README.md
```

## Run locally

Just open `index.html` in a browser — no build step. Or:

```bash
npx serve .
```

## Deploy on Vercel (from GitHub)

```bash
cd website
git init
git add .
git commit -m "dayzero ui"
git branch -M main
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
```

1. vercel.com → **Add New → Project** → import the repo.
2. Framework preset: **Other** · Root directory: `./` (or `website/` if repo is the parent) ·
   Build command: none · Output directory: `./`.
3. Deploy. Every push to `main` re-deploys.

## Wire the bridge (later)

Edit `assets/config.js`:

```js
window.DAYZERO_CONFIG = {
  apiBase: "https://daytonabypass.wispbyte.app",
  apiBaseFallback: "http://78.154.103.29:15186",
  apiKey: "",
};
```

With `apiBase` set, the Attach VPS page (`attach.html`) POSTs to `<apiBase>/v1/attach` with
`Authorization: Bearer <api key>` and the terminal prints the bridge response. If that request
fails at the network level, the page retries `apiBaseFallback` (the same bridge by direct
IP:port — useful for local testing where the https domain is unreachable). Leave both empty for
demo mode (simulated attach, no network).

The Wispbyte server files live in `bridge/` — upload all four (`index.js`, `attach.sh`, `package.json`,
`config.json`) to the server root and press Start; no env vars needed. See `bridge/README.md`.
Every user pastes their OWN Daytona API key (`dtn_...`) on the Attach page - nothing is pre-filled (`assets/config.js` keeps `apiKey` empty). The bridge stores no user key.

## Bridge contract (what the Wispbyte server should expose)

Base: `<apiBase>` · Auth: `Authorization: Bearer <the caller's own Daytona API key (dtn_...)>`

| Method | Path            | Purpose                              |
|--------|-----------------|--------------------------------------|
| POST   | `/v1/attach`    | Attach a VPS node                    |
| GET    | `/v1/nodes`     | List attached nodes                  |
| GET    | `/v1/nodes/:id` | Node status                          |
| DELETE | `/v1/nodes/:id` | Detach and clean up                  |

`POST /v1/attach` request body:

```json
{
  "ssh": "ssh -p 2222 sbx_HgXn…#eyJ…@ssh.pdx-1.us-west.daytona.com"
}
```

The bridge parses `-p` and `user@host` from that line and connects with **none** auth (the token
inside the username is the credential). Response:

```json
{ "ok": true, "id": "vps-7f3a", "status": "online", "exitCode": 0, "output": "…" }
```

Bridge behaviour: open SSH -> run the attach command once -> install and start the in-VPS
keepalive loop (`/usr/local/bin/dayzero-keepalive.sh`, `setsid nohup`, log
`/var/log/dayzero-keepalive.log`) -> close session. The loop lives inside the sandbox and
resets the Daytona timeout every 4 minutes for as long as the box runs.

## VPLink task gate (unlock flow)

Every attach must pass a VPLink task first. Flow:

1. `attach.html` -> **Attach VPS** -> `POST /api/v1/task?action=start` (body `{ "ssh": "..." }`).
2. Bridge calls `https://vplink.in/api?api=<token>&url=<publicSite>/task.html?t=<token>&alias=dz<8>`
   and returns `{ ok, token, shortUrl, expiresInSec }`. The page shows the short link.
3. The user opens the short link -> lands on `task.html?t=<token>` -> `assets/task.js` posts
   `POST /api/v1/task?action=complete { token }` -> the task is marked complete and the page
   hands out the personal link `attach.html?t=<token>`.
4. `attach.html` polls `GET /api/v1/task?action=status&token=...` until `completed`, then calls
   `POST /api/v1/attach { ssh, task: <token> }`. Opened with `?t=<token>` (personal link) the
   attach happens straight away; an expired/used token just starts a fresh VPLink task.
5. A completed task is single-use: the bridge marks it `used` after the attach succeeds.

Bridge endpoints (`?action=` shape; the `/v1/task/start|status|complete` paths do the same):

| Method | Path                                     | Purpose                                    |
|--------|------------------------------------------|--------------------------------------------|
| POST   | `/v1/task?action=start`                  | Create a task + VPLink short link          |
| GET    | `/v1/task?action=status&token=`          | `pending` / `completed` / `used`           |
| POST   | `/v1/task?action=complete`               | Mark a task complete (called by task.html) |
| POST   | `/v1/attach`                             | Body adds `"task": "<token>"`              |

`POST /v1/attach` body:

```json
{ "ssh": "ssh -p 2222 sbx_HgXn.#eyJ.@ssh.pdx-1.us-west.daytona.com", "task": "<task token>" }
```

Response adds `keepalive: { mode: "in-vps", intervalSec: 240, timeoutSec: 300 }` and the bridge
installs `/usr/local/bin/dayzero-keepalive.sh` inside the sandbox. Every 4 minutes that in-VPS
loop PATCHes the sandbox lifecycle policy back to a 300 s timeout, so Daytona never pauses the box.

If `requireTask` is `false` in `bridge/config.json` the task gate is skipped (plain attach).

## Rename the brand

`Dayzero` is a placeholder. Replace `Dayzero` in `index.html` (title, brand, footer) and the
`--mint` / `--indigo` / `--violet` tokens in `assets/style.css` to re-skin.
