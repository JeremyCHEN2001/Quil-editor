import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const bridge = readFileSync(
  new URL("./src/html-preview-bridge.js", import.meta.url),
  "utf8",
).replace(/\r\n?/g, "\n");
const bridgeHash = `'sha256-${createHash("sha256").update(bridge).digest("base64")}'`;

export default defineConfig({
  base: "./",
  define: { __PREVIEW_SCRIPT_HASH__: JSON.stringify(bridgeHash) },
  plugins: [
    {
      name: "quil-preview-script-csp",
      transformIndexHtml: {
        order: "pre",
        handler: (html) =>
          html.replace(
            "script-src 'self';",
            `script-src 'self' ${bridgeHash};`,
          ),
      },
    },
  ],
  build: { target: "es2022", chunkSizeWarningLimit: 1600 },
});
