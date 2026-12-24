export function downloadJsonFile(filename: string, payload: unknown): void {
  const safeName =
    filename
      .split(/[\\/]/)
      .pop()
      ?.replace(/[^A-Za-z0-9._-]/g, '_') || 'download.json';
  const text = JSON.stringify(payload, null, 2) + '\n';
  const blob = new Blob([text], { type: 'application/json; charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
