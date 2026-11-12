import { spawnSync } from "node:child_process";
const mac = process.platform === "darwin",
  win = process.platform === "win32";
const required = mac
  ? [
      "CSC_LINK",
      "CSC_KEY_PASSWORD",
      "APPLE_ID",
      "APPLE_APP_SPECIFIC_PASSWORD",
      "APPLE_TEAM_ID",
    ]
  : win
    ? ["CSC_LINK", "CSC_KEY_PASSWORD"]
    : [];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.error(
    "Release blocked: configure protected signing credentials: " +
      missing.join(", "),
  );
  process.exit(1);
}
for (const args of [
  ["node_modules/typescript/bin/tsc", "--noEmit"],
  ["node_modules/vite/bin/vite.js", "build"],
  [
    "node_modules/electron-builder/cli.js",
    "--publish",
    "never",
    ...(mac || win ? ["--config.forceCodeSigning=true"] : []),
    ...(mac ? ["--config.mac.notarize=true"] : []),
  ],
]) {
  const r = spawnSync(process.execPath, args, { stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status || 1);
}
