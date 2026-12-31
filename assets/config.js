/*
 * Dayzero - runtime configuration.
 *
 * apiBase: "/api" - same-origin Vercel serverless proxy (/api/v1/attach) that forwards to the
 *          bridge server-side (no browser CORS / CDN challenge / mixed content).
 * apiBaseFallback: direct bridge IP:port - used when the page is opened from disk (file://)
 *          where "/api" does not exist.
 * apiKey:  default key pre-filled on the Attach page - must match bridge/config.json's "apiKey".
 */
window.DAYZERO_CONFIG = {
  apiBase: "/api",
  apiBaseFallback: "http://78.154.103.29:15186",
  apiKey: "dz_live_082016dc43b7039a7de79d1ba25501e4",
};
