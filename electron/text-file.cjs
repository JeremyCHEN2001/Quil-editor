const { TextDecoder } = require("node:util");

const defaultFormat = { encoding: "UTF-8", bom: false, newline: "\n" };
const normalize = (text) => text.replace(/\r\n?/g, "\n");

function decode(bytes, fallback) {
  const prefix = bytes.subarray(0, 3).toString("hex");
  const encoding = prefix.startsWith("fffe")
    ? "UTF-16LE"
    : prefix.startsWith("feff")
      ? "UTF-16BE"
      : prefix === "efbbbf"
        ? "UTF-8"
        : fallback || "UTF-8";
  const bom = prefix === "efbbbf" || /^(fffe|feff)/.test(prefix);
  let text;
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    if (text.includes("\0")) throw Error("NUL");
  } catch {
    throw Error(
      "无法识别文本编码。请选择 GB18030 打开，或先将文件转换为 UTF-8。",
    );
  }
  const counts = new Map();
  for (const match of text.matchAll(/\r\n|\r|\n/g))
    counts.set(match[0], (counts.get(match[0]) || 0) + 1);
  const newline = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || "\n";
  return {
    text: normalize(text),
    format: { encoding, bom, newline, mixed: counts.size > 1 },
  };
}

function encode(text, format) {
  const { encoding, bom, newline } = format;
  const content =
    (bom ? "\ufeff" : "") + normalize(text).replace(/\n/g, newline);
  const bytes = Buffer.from(
    content,
    encoding.startsWith("UTF-16") ? "utf16le" : "utf8",
  );
  return encoding === "UTF-16BE" ? bytes.swap16() : bytes;
}

module.exports = { decode, encode, defaultFormat };
