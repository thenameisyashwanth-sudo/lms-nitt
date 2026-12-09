export function csvEscape(value: string): string {
  const safeValue = /^[\t\r\n]|^\s*[=+@-]/.test(value) ? "'" + value : value;
  return /[",\r\n]/.test(safeValue) ? '"' + safeValue.replace(/"/g, '""') + '"' : safeValue;
}
