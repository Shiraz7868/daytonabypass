# Dayzero — Daytona bypass bridge (website UI)

Static, zero-build front end. Hosted on GitHub, deployed on Vercel.
`attach.html` is the Attach VPS page: it asks only for the API key and the Daytona SSH one-liner,
then POSTs to the bridge when `apiBase` is set in `assets/config.js`.

## Files

```
website/
├── index.html          # landing (hero, how it works, features, faq, cta)
├── attach.html         # Attach VPS page (API key + Daytona SSH line + live bridge output)
├── assets/
│   ├── style.css       # full design system + animations
│   ├── config.js       # runtime config: apiBase (bridge URL)
│   ├── main.js         # landing behaviour
│   └── attach.js       # attach form + bridge call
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
  apiKey: "dz_live_…",
};
```

With `apiBase` set, the Attach VPS page (`attach.html`) POSTs to `<apiBase>/v1/attach` with
`Authorization: Bearer <api key>` and the terminal prints the bridge response. If that request
fails at the network level, the page retries `apiBaseFallback` (the same bridge by direct
IP:port — useful for local testing where the https domain is unreachable). Leave both empty for
demo mode (simulated attach, no network).

The Wispbyte server files live in `bridge/` — upload all four (`index.js`, `attach.sh`, `package.json`,
`config.json`) to the server root and press Start; no env vars needed. See `bridge/README.md`.
The API key is preset in `bridge/config.json` and pre-filled on the Attach page via `assets/config.js`.

## Bridge contract (what the Wispbyte server should expose)

Base: `<apiBase>` · Auth: `Authorization: Bearer dz_live_…`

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

Bridge behaviour: open SSH → run the attach command once → close session. No loop, no daemon,
no agent left on the VPS.

## Rename the brand

`Dayzero` is a placeholder. Replace `Dayzero` in `index.html` (title, brand, footer) and the
`--mint` / `--indigo` / `--violet` tokens in `assets/style.css` to re-skin.
