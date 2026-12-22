import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  turbopack: { root: here },
  outputFileTracingRoot: here,
  async headers() {
    return [
      {
        // The name carries the content's hash, so the file never changes under the same address.
        source: "/zama-keys/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        // Agent registration files are public data meant to be read by anyone.
        source: "/agents/:file*",
        headers: [{ key: "Access-Control-Allow-Origin", value: "*" }],
      },
      {
        // With Quiet Route on (a cookie the page sets), the browser itself refuses every direct connection except the page's own
        // files, the mixnet's topology service and its gateways (wss). A request that goes around the route fails instead of leaking.
        source: "/(.*)",
        has: [{ type: "cookie", key: "qt_route", value: "1" }],
        headers: [{ key: "Content-Security-Policy", value: "connect-src 'self' data: blob: wss: https://validator.nymtech.net; worker-src 'self' blob:" }],
      },
      {
        source: "/(.*)",
        headers: [
          // Lets the FHE WASM use SharedArrayBuffer worker threads (faster encryption).
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default nextConfig;
