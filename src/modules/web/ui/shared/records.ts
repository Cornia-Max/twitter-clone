import type { DnsRecord, DomainRecord } from '@/contracts/web';

type Input = Pick<DnsRecord, 'type' | 'name' | 'value'> & { id?: string };

const HOST = /^(\*\.)?([\w-]+\.)+[a-z]{2,}\.?$/i;
const isV4 = (text: string): boolean =>
  /^(\d{1,3}\.){3}\d{1,3}$/.test(text) && text.split('.').every((n) => Number(n) < 256);

/** Bare label inside the zone: '@' for the domain itself. */
const label = (name: string, zone: string): string => {
  const clean = name.trim().toLowerCase().replace(/\.$/, '');
  if (!clean || clean === '@' || clean === zone) return '@';
  return clean.endsWith(`.${zone}`) ? clean.slice(0, -zone.length - 1) : clean;
};

/** Why a zone cannot hold this record, or null. */
export function recordProblem(
  { id, type, name, value }: Input,
  zone: Pick<DomainRecord, 'name' | 'dns'>
): string | null {
  const text = value.trim();
  if (!text) return 'Enter a value.';
  if (type === 'A' && !isV4(text)) return 'An A record needs an IPv4 address, like 76.76.21.21.';
  if (type === 'AAAA' && !(/^[0-9a-f:]+$/i.test(text) && text.split(':').length > 2))
    return 'An AAAA record needs an IPv6 address, like 2001:db8::1.';
  if ((type === 'CNAME' || type === 'NS') && !HOST.test(text))
    return `${type === 'CNAME' ? 'A CNAME' : 'An NS'} record needs a host name, like cname.example.com.`;
  if (type === 'MX' && !/^(\d+\s+)?([\w-]+\.)+[a-z]{2,}\.?$/i.test(text))
    return 'An MX record needs a mail server, like 10 mail.example.com.';
  if (type === 'NS' && /vercel|registrar-servers|ns\.cloudflare/i.test(`${name} ${text}`))
    return 'Nameservers do not go into this list. They are set under “Nameservers”. With an A and a CNAME record in here they can stay as they are.';
  const host = label(name, zone.name);
  if (host !== '@' && !/^(\*|[\w-]+|\*(\.[\w-]+)+)(\.[\w-]+)*$/.test(host))
    return 'This host name is not valid.';
  const others = zone.dns.filter((r) => r.id !== id && label(r.name, zone.name) === host);
  if (type === 'CNAME' && host === '@' && others.some((r) => r.type === 'MX' || r.type === 'TXT'))
    return 'The root cannot be a CNAME while it has other records. Use an A record.';
  if (type === 'CNAME' && others.length)
    return `There is already a ${others[0].type} record for ${host}. A CNAME cannot share its name with other records; remove that one first.`;
  if (type !== 'CNAME' && others.some((r) => r.type === 'CNAME'))
    return `There is already a CNAME record for ${host}. Remove it first.`;
  if (others.some((r) => r.type === type && r.value.toLowerCase() === text.toLowerCase()))
    return 'This record already exists.';
  return null;
}
