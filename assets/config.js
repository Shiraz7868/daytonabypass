/*
 * Dayzero - runtime configuration.
 *
 * apiBase: the bridge endpoint (your server URL, no trailing slash).
 *          Empty "" = demo mode (simulated attach).
 * apiBaseFallback: second endpoint tried if the first is unreachable
 *          (direct IP:port of the same bridge - works from networks where the
 *          https domain is blocked; ignored on https pages due to mixed content).
 * apiKey:  default key pre-filled on the Attach page - must match bridge/config.json's "apiKey".
 */
window.DAYZERO_CONFIG = {
  apiBase: "https://daytonabypass.wispbyte.app",
  apiBaseFallback: "http://78.154.103.29:15186",
  apiKey: "dz_live_082016dc43b7039a7de79d1ba25501e4",
};
