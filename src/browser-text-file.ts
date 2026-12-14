import type { TextFormat } from "./document-session";

export function readBrowserText(bytes: Uint8Array) {
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? "UTF-16LE"
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? "UTF-16BE"
        : "UTF-8";
  const bom =
    encoding !== "UTF-8" ||
    (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf);
  let source: string;
  try {
    source = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    throw Error("无法解码文件，请先转换为 UTF-8。");
  }
  const endings = new Map<string, number>();
  for (const [ending] of source.matchAll(/\r\n|\r|\n/g))
    endings.set(ending, (endings.get(ending) ?? 0) + 1);
  const newline = [...endings].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "\n";
  const mixed = endings.size > 1;
  return {
    text: source.replace(/\r\n?/g, "\n"),
    format: { encoding, bom, newline, mixed },
    mixedSource: mixed ? source : undefined,
  };
}

export function encodeBrowserText(
  text: string,
  format: TextFormat | undefined,
  mixedSource?: string,
) {
  const body =
    mixedSource?.replace(/\r\n?/g, "\n") === text
      ? mixedSource
      : text.replace(/\n/g, format?.newline ?? "\n");
  const content = (format?.bom ? "\ufeff" : "") + body;
  const encoding = format?.encoding;
  if (encoding !== "UTF-16LE" && encoding !== "UTF-16BE")
    return new TextEncoder().encode(content);

  const bytes = new Uint8Array(content.length * 2);
  const words = new DataView(bytes.buffer);
  for (let i = 0; i < content.length; i++) {
    words.setUint16(i * 2, content.charCodeAt(i), encoding === "UTF-16LE");
  }
  return bytes;
}
