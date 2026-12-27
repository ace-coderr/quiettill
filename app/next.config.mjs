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
      // No header here may depend on a visitor's choice: browsers reuse a stored page's headers. The Quiet Route lock is in src/lib/lock.ts.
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
