import { accountsOf } from '@/world/accounts';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { checkDomain, ownedDomain, registerDomain, removeDns, setDns } from '../domains';
import { handle } from '../handlers';
import { web } from '../state';
import { premiumPrice, priceOf, splitDomain, TLDS } from '../tlds';
import { names } from './state';
import { methodOnFile } from '@/world/methods';
import type { DnsRecord, DomainRecord, SimRequest, SimResponse } from '@/contracts/web';
import type { Unsubscribe } from '@/contracts/common';

/** Namecheap's API: one address, commands as parameters, XML back, always status 200. */
const HOST = 'api.namecheap.com';

const hex = (seed: string): string => {
  const r = rng(seed);
  return Array.from({ length: 32 }, () => r.int(0, 15).toString(16)).join('');
};
export const apiSettings = (): { on: boolean; key: string; ips: string[] } =>
  names.get().api ?? { on: false, key: '', ips: [] };
export function switchApi(on: boolean, fresh = false): void {
  const { key, ips } = apiSettings();
  names.set((s) => void (s.api = { on, ips, key: !key || fresh ? hex(newId('key')) : key }));
}
export function allowIp(ip: string, allowed: boolean): string | null {
  const address = ip.trim();
  const { on, key, ips } = apiSettings();
  if (
    allowed &&
    !(/^(\d{1,3}\.){3}\d{1,3}$/.test(address) && address.split('.').every((n) => Number(n) < 256))
  )
    return 'Enter an IPv4 address such as 203.0.113.7.';
  if (allowed && ips.length >= 20) return 'Up to 20 addresses.';
  names.set((s) => {
    s.api = {
      on,
      key,
      ips: allowed ? [...new Set([...ips, address])] : ips.filter((other) => other !== address)
    };
  });
  return null;
}

const esc = (value: unknown): string => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const tag = (name: string, attributes: Record<string, unknown>, inside = ''): string => {
  const list = Object.entries(attributes)
    .map(([key, value]) => ` ${key}="${esc(value)}"`)
    .join('');
  return inside ? `<${name}${list}>${inside}</${name}>` : `<${name}${list} />`;
};

class ApiError extends Error {
  constructor(
    readonly number: number,
    message: string
  ) {
    super(message);
  }
}

const usDay = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
const money = (cents: number): string => (cents / 100).toFixed(2);
type Params = (name: string) => string;

function mine(name: string): DomainRecord {
  const domain = ownedDomain(name);
  if (!domain || domain.name !== name || domain.registrar !== 'Namecheap')
    throw new ApiError(2019166, 'The domain (' + name + ") doesn't seem to be associated with your account.");
  return domain;
}
const whole = (get: Params): string => {
  if (!get('SLD') || !get('TLD')) throw new ApiError(2010324, 'Parameter SLD or TLD is missing');
  return `${get('SLD')}.${get('TLD')}`.toLowerCase();
};
const need = (get: Params, name: string): string => {
  const value = get(name);
  if (!value) throw new ApiError(2010324, `Parameter ${name} is missing`);
  return value;
};

const COMMANDS: Record<string, (get: Params, userName: string) => Promise<string> | string> = {
  'namecheap.domains.check': async (get) => {
    const list = need(get, 'DomainList')
      .toLowerCase()
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean);
    if (list.length > 50) throw new ApiError(2011170, 'Too many domains, the limit is 50');
    const answers = await Promise.all(list.map((name) => checkDomain(name, 'Namecheap').catch(() => null)));
    return list
      .map((name, i) => {
        const quote = answers[i];
        const premium = TLDS[splitDomain(name).tld] ? premiumPrice(name) : null;
        return tag('DomainCheckResult', {
          Domain: name,
          Available: !!quote?.available,
          ErrorNo: !quote || quote.unknown ? 3031510 : 0,
          Description: !quote || quote.unknown ? 'No response from the registry' : '',
          IsPremiumName: premium !== null,
          PremiumRegistrationPrice: premium === null ? 0 : money(premium),
          PremiumRenewalPrice: premium === null ? 0 : money(premium),
          PremiumRestorePrice: 0,
          PremiumTransferPrice: 0,
          IcannFee: 0,
          EapFee: '0.0'
        });
      })
      .join('');
  },
  'namecheap.domains.create': async (get) => {
    const name = need(get, 'DomainName').toLowerCase();
    const years = Number(get('Years') || 1);
    if (!TLDS[splitDomain(name).tld]) throw new ApiError(2030280, 'TLD is not supported in API');
    const source = methodOnFile('namecheap');
    if (!source) throw new ApiError(2528166, 'Order creation failed. Add a payment method in your profile.');
    try {
      const domain = await registerDomain(name, {
        registrar: 'Namecheap',
        years,
        autoRenew: false,
        privacy: get('AddFreeWhoisguard').toLowerCase() !== 'no',
        source
      });
      const { first, renewal } = priceOf(name, 'Namecheap');
      const serial = rng(domain.id).int(100_000, 9_999_999);
      return tag('DomainCreateResult', {
        Domain: name,
        Registered: true,
        ChargedAmount: money(first + renewal * (Math.max(1, years) - 1)),
        DomainID: serial,
        OrderID: serial + 77,
        TransactionID: serial + 1311,
        WhoisguardEnable: domain.privacy,
        NonRealTimeDomain: false
      });
    } catch (error) {
      throw new ApiError(3019166, error instanceof Error ? error.message : 'Domain is not available');
    }
  },
  'namecheap.domains.getlist': (get, userName) => {
    const now = clock.now();
    const search = get('SearchTerm').toLowerCase();
    const type = get('ListType').toUpperCase();
    const all = Object.values(web.get().domains)
      .filter((d) => d.registrar === 'Namecheap' && !d.releasedAt && d.name.includes(search))
      .filter((d) =>
        type === 'EXPIRED'
          ? d.expiresAt < now
          : type === 'EXPIRING'
            ? d.expiresAt - now < 30 * 86_400_000
            : true
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    const size = Math.min(100, Math.max(10, Number(get('PageSize')) || 20));
    const page = Math.max(1, Number(get('Page')) || 1);
    const rows = all
      .slice((page - 1) * size, page * size)
      .map((d) =>
        tag('Domain', {
          ID: rng(d.id).int(100_000, 9_999_999),
          Name: d.name,
          User: userName,
          Created: usDay(d.registeredAt),
          Expires: usDay(d.expiresAt),
          IsExpired: d.expiresAt < now,
          IsLocked: d.locked,
          AutoRenew: d.autoRenew,
          WhoisGuard: d.privacy ? 'ENABLED' : 'NOTPRESENT',
          IsPremium: premiumPrice(d.name) !== null,
          IsOurDNS: d.nameservers.every((ns) => ns.endsWith('registrar-servers.com'))
        })
      )
      .join('');
    return `<DomainGetListResult>${rows}</DomainGetListResult><Paging><TotalItems>${all.length}</TotalItems><CurrentPage>${page}</CurrentPage><PageSize>${size}</PageSize></Paging>`;
  },
  'namecheap.domains.getinfo': (get, userName) => {
    const d = mine(need(get, 'DomainName').toLowerCase());
    const ours = d.nameservers.every((ns) => ns.endsWith('registrar-servers.com'));
    return tag(
      'DomainGetInfoResult',
      {
        Status: d.expiresAt < clock.now() ? 'Expired' : 'Ok',
        ID: rng(d.id).int(100_000, 9_999_999),
        DomainName: d.name,
        OwnerName: userName,
        IsOwner: true,
        IsPremium: premiumPrice(d.name) !== null
      },
      `<DomainDetails><CreatedDate>${usDay(d.registeredAt)}</CreatedDate><ExpiredDate>${usDay(d.expiresAt)}</ExpiredDate><NumYears>0</NumYears></DomainDetails>${tag('Whoisguard', { Enabled: d.privacy ? 'True' : 'False' })}${tag(
        'DnsDetails',
        { ProviderType: ours ? 'FREE' : 'CUSTOM', IsUsingOurDNS: ours },
        d.nameservers.map((ns) => `<Nameserver>${esc(ns)}</Nameserver>`).join('')
      )}`
    );
  },
  'namecheap.domains.dns.gethosts': (get) => {
    const d = mine(whole(get));
    return tag(
      'DomainDNSGetHostsResult',
      { Domain: d.name, IsUsingOurDNS: d.nameservers.every((ns) => ns.endsWith('registrar-servers.com')) },
      d.dns
        .map((record) => {
          const [, preference, target] =
            record.type === 'MX' ? (/^(\d+)\s+(.+)$/.exec(record.value) ?? []) : [];
          return tag('host', {
            HostId: rng(record.id).int(10_000, 9_999_999),
            Name: record.name,
            Type: record.type,
            Address: target ?? record.value,
            MXPref: preference ?? 10,
            TTL: record.ttl
          });
        })
        .join('')
    );
  },
  'namecheap.domains.dns.sethosts': (get) => {
    const d = mine(whole(get));
    const records: Omit<DnsRecord, 'id' | 'liveAt'>[] = [];
    for (let i = 1; get(`HostName${i}`) || get(`RecordType${i}`); i++) {
      const type = need(get, `RecordType${i}`).toUpperCase();
      const address = need(get, `Address${i}`);
      if (!['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'NS'].includes(type))
        throw new ApiError(2050900, `Invalid value for RecordType${i}`);
      records.push({
        type: type as DnsRecord['type'],
        name: need(get, `HostName${i}`),
        value: type === 'MX' ? `${get(`MXPref${i}`) || 10} ${address}` : address,
        ttl: Number(get(`TTL${i}`)) || 1800
      });
    }
    if (!records.length) throw new ApiError(2010324, 'Parameter HostName1 is missing');
    // Whatever is not in the call is deleted: the API replaces the whole zone.
    const same = (
      a: Pick<DnsRecord, 'type' | 'name' | 'value'>,
      b: Pick<DnsRecord, 'type' | 'name' | 'value'>
    ): boolean => a.type === b.type && a.name === b.name && a.value === b.value;
    for (const old of d.dns) if (!records.some((record) => same(record, old))) removeDns(d.id, old.id);
    for (const record of records) if (!d.dns.some((old) => same(record, old))) setDns(d.id, record);
    return tag('DomainDNSSetHostsResult', { Domain: d.name, IsSuccess: true });
  },
  'namecheap.domains.gettldlist': () =>
    `<Tlds>${Object.keys(TLDS)
      .map((name) =>
        tag('Tld', { Name: name, MinRegisterYears: TLDS[name].minYears ?? 1, MaxRegisterYears: 10 })
      )
      .join('')}</Tlds>`
};

async function answer(request: SimRequest): Promise<SimResponse> {
  const url = new URL(request.url);
  if (url.pathname !== '/xml.response')
    return { status: 404, headers: { 'content-type': 'text/html' }, body: '<h1>404 Not Found</h1>\n' };
  const given = new URLSearchParams(url.search);
  if (request.method === 'POST' && request.body && request.encoding !== 'base64')
    for (const [key, value] of new URLSearchParams(request.body)) given.set(key, value);
  const lower = new Map([...given].map(([key, value]) => [key.toLowerCase(), value.trim()]));
  const get: Params = (name) => lower.get(name.toLowerCase()) ?? '';
  const command = get('Command').toLowerCase();
  const started = performance.now();
  let inside = '';
  let problem: ApiError | undefined;
  try {
    const { on, key, ips } = apiSettings();
    const account = accountsOf('namecheap').find(
      ({ username }) => username?.toLowerCase() === get('ApiUser').toLowerCase()
    );
    if (!get('ApiUser')) throw new ApiError(1010101, 'Parameter APIUser is missing');
    if (!get('ApiKey')) throw new ApiError(1010102, 'Parameter APIKey is missing');
    if (!account || !on || get('ApiKey') !== key)
      throw new ApiError(1011102, 'API Key is invalid or API access has not been enabled');
    if (!command) throw new ApiError(1010104, 'Parameter Command is missing');
    if (!get('ClientIp')) throw new ApiError(1010105, 'Parameter ClientIP is missing');
    if (!ips.includes(get('ClientIp'))) throw new ApiError(1011150, `Invalid request IP: ${get('ClientIp')}`);
    if (!COMMANDS[command]) throw new ApiError(1010900, 'Parameter Command is invalid');
    inside = await COMMANDS[command](get, account.username ?? '');
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    problem = error;
  }
  const body = `<?xml version="1.0" encoding="utf-8"?>
<ApiResponse Status="${problem ? 'ERROR' : 'OK'}" xmlns="http://api.namecheap.com/xml.response">
  ${problem ? `<Errors><Error Number="${problem.number}">${esc(problem.message)}</Error></Errors>` : '<Errors />'}
  <Warnings />
  <RequestedCommand>${esc(command)}</RequestedCommand>
  ${problem ? '' : `<CommandResponse Type="${esc(command)}">\n    ${inside.replace(/></g, '>\n    <')}\n  </CommandResponse>\n  `}<Server>PHX01APIEXT01</Server>
  <GMTTimeDifference>--5:00</GMTTimeDifference>
  <ExecutionTime>${((performance.now() - started) / 1000).toFixed(3)}</ExecutionTime>
</ApiResponse>
`;
  return { status: 200, headers: { server: 'nginx', 'content-type': 'text/xml; charset=utf-8' }, body };
}

export const startApi = (): Unsubscribe => handle(HOST, answer);
