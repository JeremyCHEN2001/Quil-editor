// A hit carries the normalized disk version and a short, exact text anchor.
export interface SearchAnchor {
  version?: string;
  uniqueContext?: boolean;
  offset?: number;
  match?: string;
  before?: string;
  after?: string;
}
export function locateHit(
  raw: string,
  formatted: string,
  version: string,
  hit: SearchAnchor,
) {
  if (!hit.match || hit.offset === undefined) return null;
  let from = hit.offset;
  if (version !== hit.version) {
    if (
      !hit.uniqueContext ||
      hit.before === undefined ||
      hit.after === undefined
    )
      return null;
    const anchor = hit.before + hit.match + hit.after;
    const first = raw.indexOf(anchor);
    if (first < 0 || raw.indexOf(anchor, first + 1) !== -1) return null;
    from = first + hit.before.length;
  }
  if (!raw.startsWith(hit.match, from)) return null;
  const to = from + hit.match.length;
  if (raw === formatted) return { from, to };
  // prettyJson changes only whitespace. Search queries are trimmed, so the
  // first and last matched characters always have an exact non-space mapping.
  let j = 0,
    start = -1;
  for (let i = 0; i < to; i++) {
    if (/\s/u.test(raw[i])) continue;
    while (j < formatted.length && /\s/u.test(formatted[j])) j++;
    if (formatted[j] !== raw[i]) return null;
    if (i === from) start = j;
    j++;
  }
  return start < 0 ? null : { from: start, to: j };
}
