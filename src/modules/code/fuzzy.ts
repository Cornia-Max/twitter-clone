/** "Go to file": letters in order, better when they are together and in the file's name. */
export function fuzzy(files: string[], query: string, limit = 30): string[] {
  const wanted = query.toLowerCase().replace(/\s+/g, '');
  if (!wanted) return files.slice(0, limit);
  const score = (path: string): number => {
    const text = path.toLowerCase();
    const name = text.slice(text.lastIndexOf('/') + 1);
    if (name === wanted) return 1000;
    if (name.startsWith(wanted)) return 800 - name.length;
    if (name.includes(wanted)) return 600 - name.length;
    if (text.includes(wanted)) return 400 - text.length;
    let at = -1;
    let gaps = 0;
    for (const letter of wanted) {
      const next = text.indexOf(letter, at + 1);
      if (next < 0) return -1;
      if (at >= 0) gaps += next - at - 1;
      at = next;
    }
    return 200 - gaps - text.length * 0.1;
  };
  return files
    .map((path) => ({ path, points: score(path) }))
    .filter(({ points }) => points > -1)
    .sort((a, b) => b.points - a.points)
    .slice(0, limit)
    .map(({ path }) => path);
}

/** Where the letters of the query stand in a text, for showing them in bold. */
export function lettersIn(text: string, query: string): number[] {
  const wanted = query.toLowerCase().replace(/\s+/g, '');
  const low = text.toLowerCase();
  const whole = low.indexOf(wanted);
  if (whole >= 0) return Array.from(wanted, (_, i) => whole + i);
  const out: number[] = [];
  for (const letter of wanted) {
    const next = low.indexOf(letter, (out.at(-1) ?? -1) + 1);
    if (next < 0) return [];
    out.push(next);
  }
  return out;
}
