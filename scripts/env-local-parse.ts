export function parseEnvLocalLine(line: string): [string, string] | null {
  let trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) return null;
  if (trimmed.startsWith('export ')) trimmed = trimmed.slice('export '.length).trim();
  const eq = trimmed.indexOf('=');
  if (eq <= 0) return null;
  const key = trimmed.slice(0, eq).trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) return null;
  let value = trimmed.slice(eq + 1).trim();
  if (value.startsWith('"') || value.startsWith("'")) {
    const quote = value[0]!;
    const closeIdx = value.indexOf(quote, 1);
    value = closeIdx !== -1 ? value.slice(1, closeIdx) : value;
  } else {
    const commentIdx = value.search(/\s#/);
    if (commentIdx !== -1) value = value.slice(0, commentIdx).trim();
  }
  return [key, value];
}
