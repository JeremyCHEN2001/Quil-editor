export type FileKind = "markdown" | "text" | "json";
export function fileKind(name: string): FileKind {
  return /\.json$/i.test(name)
    ? "json"
    : /\.txt$/i.test(name)
      ? "text"
      : "markdown";
}
// Validate without round-tripping values: preserve large integers, exponents and duplicate keys.
export function prettyJson(source: string) {
  JSON.parse(source);
  const tokens =
    source.match(/"(?:\\.|[^"\\])*"|[^\s"{}\[\],:]+|[{}\[\],:]/g) || [];
  let depth = 0,
    result = "";
  const newline = () => {
    result += "\n" + "  ".repeat(depth);
  };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "{" || t === "[") {
      result += t;
      depth++;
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
  return result;
}
export function jsonError(source: string) {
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
