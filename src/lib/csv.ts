// Minimal RFC 4180 CSV writer: comma separator, CRLF line endings,
// fields with comma, quote or line break are wrapped in quotes ("" escapes a quote).

const escape = (value: string | number | null): string => {
  const text = value === null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export function toCsv(header: string[], rows: (string | number | null)[][]): string {
  return [header, ...rows].map((row) => row.map(escape).join(",")).join("\r\n") + "\r\n";
}
