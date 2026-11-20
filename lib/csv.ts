export function csvCell(value: unknown) {
  let text = String(value ?? "");
  // Treat formula prefixes, leading whitespace/controls and locale variants as text.
  if (/^[\s\u0000-\u001f\u007f]*[=+@\-＝＋＠－]/u.test(text) || /^[\t\r\n\u0000]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
