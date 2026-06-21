// CyonBlox Configuration
// ───────────────────────────────────────────────────────────────────────────
// After you deploy the server to Railway, paste your Railway URL below.
// This ONE change updates the website, CyonBlox Studio, and CyonBlox Player
// all at once — they all load this file.
//
// Example: window.CYONBLOX_SERVER_URL = "https://cyonblox-production.up.railway.app";
//
// Leave it as localhost while developing/testing on your own machine.
// ───────────────────────────────────────────────────────────────────────────

window.CYONBLOX_SERVER_URL = "http://localhost:3000";

// Auto-detect: if this file is being served FROM Railway/Render/etc itself
// (i.e. the website and server are on the same domain), just use the current
// origin automatically — no edit needed in that case.
(function () {
  const isLocalFile = window.location.protocol === "file:";
  const isLocalhost  = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  if (!isLocalFile && !isLocalhost) {
    // Website is being served from somewhere other than localhost.
    // If that "somewhere" is the same place as the server (e.g. you deployed
    // server.js itself to Railway and it serves the website too), auto-use it.
    // If the website is on Netlify (a DIFFERENT domain than the server),
    // the line above (CYONBLOX_SERVER_URL) is what actually gets used —
    // this auto-detect only kicks in when server + website share a domain.
    const looksLikeNetlify = window.location.hostname.endsWith(".netlify.app");
    if (!looksLikeNetlify) {
      window.CYONBLOX_SERVER_URL = window.location.origin;
    }
  }
})();
