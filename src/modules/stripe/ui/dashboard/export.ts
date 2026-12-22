import { clock } from '@/kernel/clock';

/** Hands a table to the player's own computer as a CSV file. */
export function downloadCsv(name: string, rows: (string | number)[][]): void {
  const text = rows
    .map((row) =>
      row
        .map((cell) => (/[",\n]/.test(String(cell)) ? `"${String(cell).replace(/"/g, '""')}"` : String(cell)))
        .join(',')
    )
    .join('\n');
  save(
    `${name}_${new Date(clock.now()).toISOString().slice(0, 10)}.csv`,
    new Blob([text], { type: 'text/csv' })
  );
}

export function save(name: string, file: Blob): void {
  const url = URL.createObjectURL(file);
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
