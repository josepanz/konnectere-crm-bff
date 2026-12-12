/** Neutraliza inyección de fórmulas en planillas: prefija con `'` los valores que empiezan con = + - @ o tab/CR. */
export function sanitizeCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/** Serializa una celda CSV (RFC 4180) con protección contra inyección de fórmulas. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = sanitizeCell(value instanceof Date ? value.toISOString() : String(value));
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function csvLine(values: readonly unknown[]): string {
  return `${values.map(csvCell).join(',')}\r\n`;
}
