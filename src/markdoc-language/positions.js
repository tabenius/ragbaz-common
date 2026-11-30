// Offsets and lines for editor adapters. Markdoc reports 0-based line numbers
// (no columns), so ranges are line-based and narrowed by searching the line text
// when a construct is inline. Offsets count UTF-16 code units, like editors do.

export function lineIndex(source) {
  const starts = [0];
  for (let i = 0; i < source.length; i += 1) if (source.charCodeAt(i) === 10) starts.push(i + 1);
  const lineCount = starts.length;
  const clamp = line => Math.max(0, Math.min(lineCount - 1, line));
  const start = line => starts[clamp(line)];
  const end = line => {
    const l = clamp(line);
    const next = l + 1 < lineCount ? starts[l + 1] - 1 : source.length;
    return next > starts[l] && source.charCodeAt(next - 1) === 13 ? next - 1 : next;  // drop \r
  };
  const lineOf = offset => {
    let lo = 0, hi = lineCount - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid - 1; }
    return lo;
  };
  return { lineCount, start, end, lineOf, text: line => source.slice(start(line), end(line)) };
}

/** Range of a whole line, or of `needle` on that line when it is present. */
export function lineRange(index, line, needle) {
  const from = index.start(line), to = index.end(line);
  if (needle) {
    const at = index.text(line).indexOf(needle);
    if (at >= 0) return { from: from + at, to: from + at + needle.length };
  }
  return { from, to: Math.max(to, from) };
}
