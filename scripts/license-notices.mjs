import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const lock = readJson("package-lock.json");
const sections = [
  "Quil — Third-party software licenses and notices",
  "Quil's own source code is licensed under MIT. The following dependencies retain their respective licenses.",
  "elkjs is used under EPL-2.0. Upstream source: https://github.com/kieler/elkjs; published versions: https://www.npmjs.com/package/elkjs",
];

for (const [directory, entry] of Object.entries(lock.packages)) {
  if (!directory || entry.dev || !existsSync(directory)) continue;

  const manifest = readJson(join(directory, "package.json"));
  const noticeFiles = readdirSync(directory, { withFileTypes: true })
    .filter(
      (file) =>
        file.isFile() && /^(license|licence|copying|notice|copyright)([._-]|$)/i.test(file.name),
    )
    .map((file) => file.name)
    .sort();
  const source = entry.resolved || manifest.repository?.url || manifest.homepage || "";
  sections.push(
    [
      `${manifest.name}@${manifest.version}`,
      `License: ${manifest.license || entry.license || "See accompanying license text"}`,
      `Source: ${source}`,
      ...noticeFiles.map((name) => `${name}\n${readFileSync(join(directory, name), "utf8")}`),
    ].join("\n\n"),
  );
}

copyFileSync("LICENSE", "dist/LICENSE");
writeFileSync("dist/THIRD_PARTY_NOTICES.txt", sections.join("\n\n----------------------------------------\n\n"));
