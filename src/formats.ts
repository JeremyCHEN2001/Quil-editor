export type FileKind = "markdown" | "text" | "json" | "html";
export function fileKind(name: string): FileKind {
  if (/\.html?$/i.test(name)) return "html";
  return /\.json$/i.test(name)
    ? "json"
    : /\.txt$/i.test(name)
      ? "text"
      : "markdown";
}
// Validate without round-tripping values: preserve large integers, exponents and duplicate keys.
export function prettyJson(source: string) {
  if (source.length > 4_000_000) throw Error("JSON 超出格式化大小上限");
  JSON.parse(source);
  const tokens =
    source.match(/"(?:\\.|[^"\\])*"|[^\s"{}\[\],:]+|[{}\[\],:]/g) || [];
  let depth = 0,
    result = "";
  const newline = () => {
    result += "\n" + "  ".repeat(depth);
  };
  for (let i = 0; i < tokens.length; i++) {
    if (result.length > 8_000_000) throw Error("格式化结果超过 800 万字符");
    const t = tokens[i];
    if (t === "{" || t === "[") {
      result += t;
      depth++;
      if (depth > 256) throw Error("JSON 嵌套超过 256 层");
      if (tokens[i + 1] !== "}" && tokens[i + 1] !== "]") newline();
    } else if (t === "}" || t === "]") {
      depth--;
      if (tokens[i - 1] !== "{" && tokens[i - 1] !== "[") newline();
      result += t;
    } else if (t === ",") {
      result += t;
      newline();
    } else if (t === ":") result += ": ";
    else result += t;
  }
  if (result.length > 8_000_000) throw Error("格式化结果超过 800 万字符");
  return result;
}
export function jsonError(source: string) {
  if (source.length > 4_000_000) return null;

  try {
    JSON.parse(source);
    return "";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
export function plainHtml(text: string) {
  return (
    '<pre class="plain-document">' +
    text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") +
    "</pre>"
  );
}
