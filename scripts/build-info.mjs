import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

let commit = process.env.GITHUB_SHA?.slice(0, 12);
if (!commit) {
  try {
    const git = (args) =>
      execFileSync("git", args, {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    commit = git(["rev-parse", "--short=12", "HEAD"]);
    if (git(["status", "--porcelain"])) commit += "（含本地改动）";
  } catch {}
}
const channel =
  process.env.GITHUB_REF_TYPE === "tag"
    ? "发布预览版"
    : process.env.CI
      ? "CI 测试构建"
      : "本地构建";
writeFileSync("dist/build-info.json", JSON.stringify({ channel, commit }));
