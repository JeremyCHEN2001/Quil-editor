import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const svg = fs.readFileSync(path.join(root, "logo.svg"), "utf8");
const dataUrl =
  "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];

const browser = await chromium.launch({
  channel: process.env.CI ? undefined : "chrome",
});
const page = await browser.newPage();
const png = new Map();
for (const size of sizes) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<body style="margin:0;overflow:hidden"><img style="display:block" src="${dataUrl}" width="${size}" height="${size}"></body>`,
  );
  await page.locator("img").evaluate(async (img) => {
    await img.decode();
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  });
  png.set(size, await page.screenshot({ omitBackground: true }));
}
await browser.close();

const build = path.join(root, "build");
fs.mkdirSync(build, { recursive: true });
fs.mkdirSync(path.join(root, "public"), { recursive: true });
fs.writeFileSync(path.join(build, "icon.png"), png.get(512));
fs.writeFileSync(path.join(root, "electron", "icon.png"), png.get(512));
fs.copyFileSync(
  path.join(root, "logo.svg"),
  path.join(root, "public", "favicon.svg"),
);

// ICNS accepts PNG payloads; this avoids the macOS-only iconutil dependency.
const chunks = [];
for (const [type, size] of [
  ["icp4", 16],
  ["icp5", 32],
  ["icp6", 64],
  ["ic07", 128],
  ["ic08", 256],
  ["ic09", 512],
  ["ic10", 1024],
]) {
  const data = png.get(size);
  const header = Buffer.alloc(8);
  header.write(type, 0, 4, "ascii");
  header.writeUInt32BE(data.length + 8, 4);
  chunks.push(header, data);
}
const icnsHeader = Buffer.alloc(8);
icnsHeader.write("icns");
icnsHeader.writeUInt32BE(8 + chunks.reduce((sum, b) => sum + b.length, 0), 4);
fs.writeFileSync(
  path.join(build, "icon.icns"),
  Buffer.concat([icnsHeader, ...chunks]),
);

const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(icoSizes.length, 4);
const entries = [];
const blobs = [];
let offset = 6 + 16 * icoSizes.length;
for (const size of icoSizes) {
  const data = png.get(size);
  const entry = Buffer.alloc(16);
  entry.writeUInt8(size === 256 ? 0 : size, 0);
  entry.writeUInt8(size === 256 ? 0 : size, 1);
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(data.length, 8);
  entry.writeUInt32LE(offset, 12);
  entries.push(entry);
  blobs.push(data);
  offset += data.length;
}
fs.writeFileSync(
  path.join(build, "icon.ico"),
  Buffer.concat([header, ...entries, ...blobs]),
);

console.log(
  "Generated build/icon.icns, build/icon.ico, build/icon.png, electron/icon.png, public/favicon.svg",
);
