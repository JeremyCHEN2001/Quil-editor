const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const documentExtension = /\.(md|markdown|mdown|txt|json|html?)$/i;
const types = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};
function within(root, file) {
  const relative = path.relative(root, file);
  return (
    relative === "" ||
    (!relative.startsWith(".." + path.sep) &&
      relative !== ".." &&
      !path.isAbsolute(relative))
  );
}
class Workspace {
  root = null;
  async choose(root) {
    this.root = await fs.realpath(root);
    return { name: path.basename(this.root), entries: await this.list("") };
  }
  async resolve(relative) {
    if (!this.root || typeof relative !== "string" || path.isAbsolute(relative))
      throw Error("请先打开工作文件夹");
    const file = await fs.realpath(path.resolve(this.root, relative));
    if (!within(this.root, file)) throw Error("路径超出工作文件夹");
    return file;
  }
  async list(relative) {
    const dir = await this.resolve(relative);
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries
      .filter(
        (e) =>
          !e.name.startsWith(".") &&
          !["node_modules", "dist", "release"].includes(e.name) &&
          !e.isSymbolicLink() &&
          (e.isDirectory() || documentExtension.test(e.name)),
      )
      .sort(
        (a, b) =>
          Number(b.isDirectory()) - Number(a.isDirectory()) ||
          a.name.localeCompare(b.name),
      )
      .map((e) => ({
        name: e.name,
        path: path
          .relative(this.root, path.join(dir, e.name))
          .split(path.sep)
          .join("/"),
        directory: e.isDirectory(),
      }));
  }
  async document(relative) {
    const file = await this.resolve(relative);
    if (!documentExtension.test(file))
      throw Error("仅支持 Markdown、TXT、JSON 或 HTML 文件");
    return file;
  }
  async resolveResource(src, currentPath) {
    if (
      !currentPath ||
      typeof src !== "string" ||
      src.length > 4096 ||
      /^[a-z][a-z\d+.-]*:|^[/\\]/i.test(src)
    )
      throw Error("资源路径无效或文档尚未保存");
    currentPath = await fs.realpath(currentPath);
    let decoded;
    try {
      decoded = decodeURIComponent(src);
    } catch {
      decoded = src;
    }
    const file = await fs.realpath(
      path.resolve(path.dirname(currentPath), decoded),
    );
    const root =
      this.root && within(this.root, currentPath)
        ? this.root
        : await fs.realpath(path.dirname(currentPath));
    if (!within(root, file)) throw Error("资源超出已打开文件夹");
    return file;
  }
  async resolveImage(src, currentPath) {
    const file = await this.resolveResource(src, currentPath);
    const mime = types[path.extname(file).toLowerCase()];
    if (!mime) throw Error("不支持的图片格式");
    if ((await fs.stat(file)).size > 20 * 1024 * 1024)
      throw Error("图片超过 20MB");
    return { file, mime };
  }
  async image(src, currentPath) {
    const { file, mime } = await this.resolveImage(src, currentPath);
    return `data:${mime};base64,${(await fs.readFile(file)).toString("base64")}`;
  }
  async resolveStylesheet(src, currentPath) {
    const file = await this.resolveResource(src, currentPath);
    const info = await fs.stat(file);
    if (
      path.extname(file).toLowerCase() !== ".css" ||
      !info.isFile() ||
      info.size > 1024 * 1024
    )
      throw Error("只支持 1 MB 以内的本地 CSS 文件");
    return file;
  }
  async stylesheet(src, currentPath) {
    return fs.readFile(await this.resolveStylesheet(src, currentPath), "utf8");
  }
  async importImage(data, currentPath) {
    if (typeof data !== "string" || data.length > 8 * 1024 * 1024)
      throw Error("图片超过 5MB");
    const match = /^data:image\/(png|jpeg|gif|webp);base64,([\w+/=]+)$/.exec(
      data,
    );
    if (!match) throw Error("图片格式无效");
    if (!currentPath) return data;
    const parent = await fs.realpath(path.dirname(currentPath));
    const dir = path.join(parent, "assets");
    await fs.mkdir(dir, { recursive: true });
    if (!within(parent, await fs.realpath(dir)))
      throw Error("资源目录不可指向外部");
    const name = `${randomUUID()}.${match[1] === "jpeg" ? "jpg" : match[1]}`;
    await fs.writeFile(path.join(dir, name), Buffer.from(match[2], "base64"), {
      flag: "wx",
    });
    return `assets/${name}`;
  }
}
module.exports = { Workspace, within };
