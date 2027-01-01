/*
 * Dayzero - runtime configuration.
 *
 * apiBase: "/api" - same-origin Vercel serverless proxy (/api/v1/attach) that forwards to the
 *          bridge server-side (no browser CORS / CDN challenge / mixed content).
 * apiBaseFallback: direct bridge IP:port - used when the page is opened from disk (file://)
 *          where "/api" does not exist.
 * apiKey:  empty - every user pastes their own Daytona API key (dtn_...) on the Attach page.
 */
window.DAYZERO_CONFIG = {
  apiBase: "/api",
  apiBaseFallback: "http://78.154.103.29:15186",
  apiKey: "",
};
