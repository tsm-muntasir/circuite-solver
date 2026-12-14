export function download(name, text, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Builds CSV text. cols: [{ name, y: ArrayLike<number> }]. */
export function toCsv(xName, x, cols) {
  const lines = [[xName, ...cols.map((c) => c.name)].join(',')];
  for (let i = 0; i < x.length; i++) lines.push([x[i], ...cols.map((c) => c.y[i])].join(','));
  return lines.join('\n');
}
