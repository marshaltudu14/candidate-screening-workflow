/** A leading = + - @ would run as a formula in a spreadsheet, so it is quoted as text. */
function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  // A whole Indian mobile number cannot be a formula, so it stays readable.
  if (/^[=+\-@\t\r]/.test(text) && !/^\+91 \d{5} \d{5}$/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const toCsv = (rows: unknown[][]) =>
  "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
