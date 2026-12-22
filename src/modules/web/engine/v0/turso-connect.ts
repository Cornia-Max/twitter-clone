import { tryService } from '@/kernel/services';
import { currentAccount } from '@/world/accounts';
import { currentCompany } from '@/world/company';
import { offerConnection } from '@/world/connect';
import { openDoor } from '@/world/hands';
import { openUrl } from '@/os/api';
import { createDatabase, createDbToken, databaseAt, revokeDbToken, tablesOf, turso } from './turso';
import type { Connector, Site } from '@/contracts/connect';
import type { Unsubscribe } from '@/contracts/common';

const isUrl = (name: string): boolean => /(TURSO|LIBSQL).*URL|^DATABASE_URL$/.test(name);
const isToken = (name: string): boolean => /(TURSO|LIBSQL|DATABASE).*TOKEN/.test(name);

/** `DATABASE_URL` alone says nothing about the kind of database: the code around it does. */
const speaksTurso = (site: Site): boolean =>
  site.names.some((name) => /TURSO|LIBSQL/.test(name)) ||
  /@libsql\/client|provider\s*=\s*"sqlite"/.test(
    `${site.file('/package.json') ?? ''}${site.file('/prisma/schema.prisma') ?? ''}`
  );

const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20) || 'team';

const connector: Connector = {
  id: 'database',
  name: 'Turso',
  brand: 'turso',
  what: 'Database for accounts and everything the site keeps',
  order: 10,
  reads: (name) => /TURSO|LIBSQL/.test(name),
  wanted: (site) => speaksTurso(site) && site.names.some((name) => isUrl(name) || isToken(name)),
  keys: ({ names }) => [
    {
      name: names.find(isUrl) ?? 'TURSO_DATABASE_URL',
      label: 'Database address',
      example: 'libsql://…turso.io',
      secret: false,
      where: 'https://app.turso.tech/'
    },
    {
      name: names.find(isToken) ?? 'TURSO_AUTH_TOKEN',
      label: 'Auth token',
      example: 'eyJ…',
      secret: true,
      where: 'https://app.turso.tech/'
    }
  ],
  problem(name, value) {
    if (isUrl(name))
      return !/^(libsql|https):\/\/[\w.-]+\.turso\.io\/?$/.test(value)
        ? 'The address looks like libsql://name-team.turso.io.'
        : databaseAt(value)
          ? null
          : 'There is no database at this address.';
    return !/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(value)
      ? 'The token begins with eyJ and has two dots in it.'
      : Object.values(turso.get().databases).some(({ tokens }) => tokens.some((t) => t.secret === value))
        ? null
        : 'Turso does not know this token.';
  },
  account() {
    const account = currentAccount('vercel');
    if (!account) return null;
    const company = currentCompany();
    return {
      name: company?.name ?? account.displayName,
      why: 'through your Vercel team, free up to 5 GB'
    };
  },
  open: {
    text: 'A database belongs to a Vercel account, and you are signed out.',
    label: 'Sign in to Vercel',
    run: () => openUrl('https://vercel.com/login', { preferApp: true })
  },
  async attach(site, earlier) {
    const before = databaseAt(site.env[site.names.find(isUrl) ?? 'TURSO_DATABASE_URL']);
    // Disconnecting takes the key back and keeps the data: connecting again finds the same database.
    const kept = earlier && turso.get().databases[earlier.refs.database];
    const same = Object.values(turso.get().databases).find(({ name }) => name === databaseName(site));
    const db =
      before ??
      kept ??
      same ??
      createDatabase(
        databaseName(site),
        slug(currentCompany()?.name ?? currentAccount('vercel')?.username ?? 'team')
      );
    const token = createDbToken(db.id);
    if (earlier?.refs.token) revokeDbToken(db.id, earlier.refs.token);
    return {
      env: {
        [site.names.find(isUrl) ?? 'TURSO_DATABASE_URL']: `libsql://${db.host}`,
        [site.names.find(isToken) ?? 'TURSO_AUTH_TOKEN']: token.secret
      },
      detail: `database “${db.name}”`,
      refs: { database: db.id, token: token.id }
    };
  },
  async check(site) {
    const net = tryService('net');
    const url = site.env[site.names.find(isUrl) ?? 'TURSO_DATABASE_URL'];
    const token = site.env[site.names.find(isToken) ?? 'TURSO_AUTH_TOKEN'];
    if (!net || !url) throw new Error('The database address is missing.');
    const answer = await net.fetch({
      url: `${url.replace(/^libsql:/, 'https:').replace(/\/$/, '')}/v2/pipeline`,
      method: 'POST',
      headers: { authorization: `Bearer ${token ?? ''}`, 'content-type': 'application/json' },
      body: JSON.stringify({ requests: [{ type: 'execute', stmt: { sql: 'SELECT 1' } }, { type: 'close' }] }),
      origin: 'app'
    });
    if (answer.status !== 200)
      throw new Error((JSON.parse(answer.body) as { error?: string }).error ?? 'The database said no.');
    const db = databaseAt(url);
    const tables = db ? await tablesOf(db.id) : [];
    return tables.length
      ? `${tables.length} ${tables.length === 1 ? 'table' : 'tables'}, it answers`
      : 'it answers';
  },
  detach({ refs }) {
    if (refs.database && refs.token) revokeDbToken(refs.database, refs.token);
  }
};

/** Two projects never share one by accident: the name carries the end of the project's address. */
const databaseName = (site: Site): string => new URL(site.address).hostname.split('.')[0].slice(0, 40);

export const startTursoConnect = (): Unsubscribe[] => [
  offerConnection(connector),
  openDoor({
    service: 'turso',
    keysIn: (text) =>
      text.includes('eyJhbGciOiJFZERTQSI')
        ? [...new Set(text.match(/\beyJhbGciOiJFZERTQSI[\w-]*\.[\w-]{20,}\.[\w-]{20,}/g) ?? [])].map(
            (secret) => {
              const db = Object.values(turso.get().databases).find(({ tokens }) =>
                tokens.some((token) => token.secret === secret)
              );
              return {
                secret,
                shown: `eyJ…${secret.slice(-4)}`,
                works: !!db,
                what: db ? `a token for the database ${db.name}` : 'a token no database here knows',
                ...(!db && { unknown: true })
              };
            }
          )
        : [],
    rights: (_actor, keys) => keys.map(({ shown }) => `${shown}, a token for a database`)
  })
];
