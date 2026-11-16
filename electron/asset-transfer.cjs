const fs = require("node:fs/promises");
const path = require("node:path");
const { COPYFILE_EXCL } = require("node:fs").constants;
const { within } = require("./workspace.cjs");

async function cleanupFiles(files) {
  await Promise.all(files.map((file) => fs.unlink(file).catch(() => {})));
}
async function copyRelativeResources(
  workspace,
  sources,
  original,
  target,
  created,
  confirmPartial,
) {
  if (!Array.isArray(sources) || !sources.length) return true;
  const parent = await fs.realpath(path.dirname(target));
  const originalParent = original
    ? await fs.realpath(path.dirname(original))
    : null;
  if (originalParent === parent) return true;
  const plan = [],
    skipped = [];
  for (const src of sources.slice(0, 200)) {
    try {
      const file =
        /\.html?$/i.test(original || "") &&
        /\.css$/i.test(decodeURIComponent(src))
          ? await workspace.resolveStylesheet(src, original)
          : (await workspace.resolveImage(src, original)).file;
      const destination = path.resolve(parent, decodeURIComponent(src));
      // Keep the document text intact. Only create resources inside its new folder.
      if (
        !within(parent, destination) ||
        destination === target ||
        destination === parent
      )
        throw Error("资源路径超出目标文件夹");
      let dir = parent;
      for (const segment of path
        .relative(parent, path.dirname(destination))
        .split(path.sep)
        .filter(Boolean)) {
        dir = path.join(dir, segment);
        const entry = await fs.lstat(dir).catch((e) => {
          if (e.code === "ENOENT") return null;
          throw e;
        });
        if (entry && !entry.isDirectory()) throw Error("资源目录已被占用");
      }
      const entry = await fs.lstat(destination).catch((e) => {
        if (e.code === "ENOENT") return null;
        throw e;
      });
      if (entry) {
        if (
          !entry.isFile() ||
          entry.size > 20 * 1024 * 1024 ||
          !(await fs.readFile(destination)).equals(await fs.readFile(file))
        )
          throw Error("存在同名资源");
      } else plan.push({ file, destination });
    } catch {
      skipped.push(src);
    }
  }
  if (sources.length > 200) skipped.push("超出每次可复制的 200 项资源");
  if (skipped.length && !(await confirmPartial(skipped))) return false;
  for (const { file, destination } of plan) {
    let dir = parent;
    for (const segment of path
      .relative(parent, path.dirname(destination))
      .split(path.sep)
      .filter(Boolean)) {
      dir = path.join(dir, segment);
      await fs.mkdir(dir).catch((e) => {
        if (e.code !== "EEXIST") throw e;
      });
      if (!(await fs.lstat(dir)).isDirectory()) throw Error("资源目录已变化");
    }
    await fs.copyFile(file, destination, COPYFILE_EXCL);
    created.push(destination);
  }
  return true;
}

module.exports = { cleanupFiles, copyRelativeResources };
