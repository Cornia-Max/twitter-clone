/** Judges what an outsider gets for asking. Pure. */

export interface Haul {
  records: number;
  /** Names of the fields that make it somebody's data. */
  fields: string[];
  /** Mail addresses in it, at most a handful, to know whom it concerns. */
  addresses: string[];
}

const PERSONAL =
  /^(e?_?mail|email_?address|phone|phone_?number|mobile|address|street|password|password_?hash|ssn|birthday|date_?of_?birth|dob|card|iban|ip|ip_?address|full_?name|first_?name|last_?name)$/i;
/** On its own a name is no secret, and a phone number is often on a contact page. */
const TELLING = /mail|password|ssn|birth|dob|card|iban|^ip/i;
const MAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value);

function judgeRows(rows: Row[]): Haul | null {
  if (rows.length < 2) return null;
  const count = new Map<string, number>();
  for (const row of rows.slice(0, 200))
    for (const [key, value] of Object.entries(row))
      if (value && PERSONAL.test(key)) count.set(key, (count.get(key) ?? 0) + 1);
  const needed = Math.min(rows.length, 200) / 2;
  const fields = [...count].filter(([, n]) => n >= needed).map(([key]) => key);
  if (!fields.some((key) => TELLING.test(key))) return null;
  const addresses = rows
    .slice(0, 20)
    .flatMap((row) =>
      Object.values(row).flatMap((v) => (typeof v === 'string' ? (MAIL.exec(v)?.[0] ?? []) : []))
    );
  // The same address in every row is the site's own contact address.
  const people = [...new Set(addresses.map((a) => a.toLowerCase()))];
  if (addresses.length > 1 && people.length === 1) return null;
  return { records: rows.length, fields, addresses: people.slice(0, 5) };
}

function lists(value: unknown, depth = 0): Row[][] {
  if (depth > 3) return [];
  if (Array.isArray(value)) return value.some(isRow) ? [value.filter(isRow)] : [];
  return isRow(value) ? Object.values(value).flatMap((v) => lists(v, depth + 1)) : [];
}

function table(text: string): Row[] {
  const [head, ...rows] = text.trim().split(/\r?\n/);
  const cut = head.includes(';') && !head.includes(',') ? ';' : head.includes('\t') ? '\t' : ',';
  const keys = head.split(cut).map((k) => k.trim().replace(/^"|"$/g, ''));
  if (keys.length < 2) return [];
  return rows.map((row) =>
    Object.fromEntries(row.split(cut).map((v, i) => [keys[i] ?? '', v.replace(/^"|"$/g, '')]))
  );
}

/** Records about people in an answer or a file. Null when there are none, which is nearly always. */
export function personalRecords(body: string, type: string): Haul | null {
  if (/json/.test(type) || /^\s*[[{]/.test(body)) {
    try {
      const found = lists(JSON.parse(body))
        .map(judgeRows)
        .filter((haul): haul is Haul => !!haul)
        .sort((a, b) => b.records - a.records);
      return found[0] ?? null;
    } catch {
      return null;
    }
  }
  return /csv|tab-separated/.test(type) ? judgeRows(table(body)) : null;
}
