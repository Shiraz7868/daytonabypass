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
  apiKey: "",
};
