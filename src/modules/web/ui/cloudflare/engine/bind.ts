import { AUTO, canProxy, fullName, shortName } from './state';
import type { Site, ZoneRecord } from './state';
import type { RecordInput } from './zones';

const quote = (text: string): string => `"${text.replace(/(["\\])/g, '\\$1')}"`;

/** The zone as a BIND file, as "Export" gives it. */
export function toBind(site: Site, at: Date): string {
  const line = (r: ZoneRecord): string => {
    const data =
      r.type === 'TXT'
        ? quote(r.content.replace(/^"(.*)"$/s, '$1'))
        : r.type === 'MX'
          ? `${r.priority ?? 10} ${r.content}.`
          : r.type === 'A' || r.type === 'AAAA'
            ? r.content
            : `${r.content}.`;
    const note = r.comment || (canProxy(r.type) ? `cf_tags=cf-proxied:${r.proxied}` : '');
    return `${fullName(r.name, site.name)}.\t${r.ttl}\tIN\t${r.type}\t${data}${note ? ` ; ${note}` : ''}`;
  };
  const kinds = [...new Set(site.records.map(({ type }) => type))].sort();
  return [
    ';;',
    `;; Domain:     ${site.name}.`,
    `;; Exported:   ${at.toISOString().slice(0, 19).replace('T', ' ')}`,
    ';;',
    ...kinds.flatMap((type) => [
      '',
      `;; ${type} Records`,
      ...site.records.filter((r) => r.type === type).map(line)
    ]),
    ''
  ].join('\n');
}

const TYPES = new Set(['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT']);

/** Reads the records of a BIND file. Lines it does not understand are counted, not guessed. */
export function fromBind(
  text: string,
  zone: string,
  proxied: boolean
): { records: RecordInput[]; skipped: number } {
  const records: RecordInput[] = [];
  let skipped = 0;
  let origin = `${zone}.`;
  let owner = '@';
  let ttl = AUTO;
  for (const raw of text.split(/\r?\n/)) {
    // A semicolon inside quotes belongs to the text.
    const line = raw.replace(/^((?:[^";]|"(?:[^"\\]|\\.)*")*);.*$/, '$1');
    if (!line.trim()) continue;
    const order = /^\$(ORIGIN|TTL)\s+(\S+)/i.exec(line);
    if (order) {
      if (order[1].toUpperCase() === 'TTL') ttl = Number(order[2]) || AUTO;
      else origin = order[2];
      continue;
    }
    const match = /^(\S*)\s+(?:(\d+)\s+)?(?:IN\s+)?(?:(\d+)\s+)?([A-Za-z]+)\s+(.+?)\s*$/.exec(line);
    const type = match?.[4].toUpperCase() ?? '';
    if (!match || !TYPES.has(type)) {
      if (!/\bSOA\b|^\s*[\d)]/i.test(line)) skipped++;
      continue;
    }
    owner = match[1] || owner;
    const absolute = owner.endsWith('.') ? owner : owner === '@' ? origin : `${owner}.${origin}`;
    if (!absolute.toLowerCase().replace(/\.$/, '').endsWith(zone)) {
      skipped++;
      continue;
    }
    const kind = type as ZoneRecord['type'];
    const name = shortName(absolute, zone);
    if (kind === 'NS' && name === '@') continue;
    const mail = kind === 'MX' ? /^(\d+)\s+(\S+)$/.exec(match[5]) : null;
    const target = mail ? mail[2] : match[5];
    const content =
      kind === 'TXT'
        ? [...target.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, '$1')).join('') ||
          target
        : kind === 'A' || kind === 'AAAA'
          ? target
          : (target.endsWith('.') ? target : target === '@' ? origin : `${target}.${origin}`).replace(
              /\.$/,
              ''
            );
    records.push({
      type: kind,
      name,
      content,
      proxied: proxied && canProxy(kind),
      ttl: Number(match[2] ?? match[3] ?? ttl) || AUTO,
      comment: '',
      ...(kind === 'MX' && { priority: mail ? Number(mail[1]) : 10 })
    });
  }
  return { records, skipped };
}
