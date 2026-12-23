import { ADMIN_PAGE, ADMIN_ROUTE } from './admin';
import { account, AUTH, AUTH_ROUTE, FORGOT, FORM, RESET, SIGN_IN, SIGN_UP, USE_USER } from './auth';
import {
  BILLING_PANEL,
  billingRoute,
  PLAN_BUTTON,
  PLANS,
  PRICING_PAGE,
  PRICING_TABLE,
  STRIPE,
  USE_BILLING
} from './billing';
import { COMMENTS } from './comments';
import { INBOX, INBOX_ROUTE } from './inbox';
import { BUY_BUTTON, ORDERS, SHOP, SHOP_ROUTE, THANKS } from './shop';
import { coreTables, CRYPTO, DB, MAIL, OWN_TABLES } from './data';

/** Working parts a project can start from. `billing` and `admin` need accounts, accounts need the database. */
export const KITS = ['database', 'auth', 'billing', 'mail', 'admin', 'comments', 'shop', 'inbox'] as const;
export type Kit = (typeof KITS)[number];

export function withParts(kits: readonly string[]): Kit[] {
  const wanted = new Set(kits);
  if (['billing', 'admin', 'shop'].some((one) => wanted.has(one))) wanted.add('auth');
  if (wanted.has('auth') || wanted.has('inbox')) for (const part of ['database', 'mail']) wanted.add(part);
  return KITS.filter((kit) => wanted.has(kit));
}

export interface SiteInfo {
  name: string;
  tagline: string;
}

export interface Look {
  /** Names of Google fonts. */
  body: string;
  display: string;
  /** '--background': '#fff' ... */
  tokens: Record<string, string>;
}

/** What a page can count on: every one of these has a value, whatever the model left out. */
const TOKENS: Record<string, string> = {
  background: '#ffffff',
  foreground: '#0a0a0a',
  card: '#ffffff',
  'card-foreground': '#0a0a0a',
  muted: '#f4f4f5',
  'muted-foreground': '#63636b',
  primary: '#171717',
  'primary-foreground': '#ffffff',
  accent: '#f4f4f5',
  'accent-foreground': '#171717',
  border: '#e4e4e7',
  radius: '0.625rem'
};
const NAMES = Object.keys(TOKENS).filter((name) => name !== 'radius');

export const tokenLines = (tokens: Record<string, string>): string =>
  Object.entries({ ...TOKENS, ...tokens })
    .map(([name, value]) => `  --${name}: ${value};`)
    .join('\n');

const css = ({ tokens }: Look): string => `@import 'tailwindcss';

:root {
${tokenLines(tokens)}
}

@theme inline {
${NAMES.map((name) => `  --color-${name}: var(--${name});`).join('\n')}
  --font-sans: var(--font-body);
  --font-display: var(--font-heading);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);
  --radius-2xl: calc(var(--radius) + 8px);
}

@layer base {
  * {
    border-color: var(--border);
  }
  html {
    scroll-behavior: smooth;
  }
  body {
    background: var(--background);
    color: var(--foreground);
    font-family: var(--font-sans);
    -webkit-font-smoothing: antialiased;
  }
  h1,
  h2,
  h3 {
    text-wrap: balance;
  }
  button {
    cursor: pointer;
  }
}
`;

const fontName = (name: string): string => name.trim().replace(/\s+/g, '_');

function layout({ name, tagline }: SiteInfo, { body, display }: Look): string {
  const names = [...new Set([fontName(body), fontName(display)])];
  return `import { ${names.join(', ')} } from 'next/font/google';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import './globals.css';

const body = ${fontName(body)}({ subsets: ['latin'], variable: '--font-body' });
const heading = ${fontName(display)}({ subsets: ['latin'], variable: '--font-heading' });

export const metadata = {
  title: { default: ${JSON.stringify(tagline ? `${name} – ${tagline}` : name)}, template: ${JSON.stringify(`%s – ${name}`)} },
  description: ${JSON.stringify(tagline || name)}
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={body.variable + ' ' + heading.variable}>
      <body>
        <SiteHeader />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
`;
}

const pkg = (name: string): string =>
  `${JSON.stringify(
    {
      name,
      version: '0.1.0',
      private: true,
      scripts: { dev: 'next dev', build: 'next build', start: 'next start' },
      dependencies: {
        'lucide-react': '^0.546.0',
        next: '16.0.10',
        react: '19.2.0',
        'react-dom': '19.2.0'
      },
      devDependencies: {
        '@tailwindcss/postcss': '^4.1.9',
        '@types/node': '^22',
        '@types/react': '^19',
        '@types/react-dom': '^19',
        tailwindcss: '^4.1.9',
        typescript: '^5'
      }
    },
    null,
    2
  )}\n`;

const TSCONFIG = `${JSON.stringify(
  {
    compilerOptions: {
      target: 'ES2022',
      lib: ['dom', 'dom.iterable', 'esnext'],
      strict: true,
      noEmit: true,
      module: 'esnext',
      moduleResolution: 'bundler',
      resolveJsonModule: true,
      isolatedModules: true,
      jsx: 'preserve',
      plugins: [{ name: 'next' }],
      paths: { '@/*': ['./*'] }
    },
    include: ['next-env.d.ts', '**/*.ts', '**/*.tsx'],
    exclude: ['node_modules']
  },
  null,
  2
)}\n`;

/** The files every new project has before the first page is written. */
export const frame = (slug: string, site: SiteInfo, look: Look): Record<string, string> => ({
  '/package.json': pkg(slug),
  '/tsconfig.json': TSCONFIG,
  '/postcss.config.mjs': `export default { plugins: { '@tailwindcss/postcss': {} } };\n`,
  '/.gitignore': 'node_modules\n.next\n.env*\n!.env.example\n',
  '/lib/site.ts': `/** What the site is called. */\nexport const site = ${JSON.stringify(site, null, 2)};\n`,
  '/app/globals.css': css(look),
  '/app/layout.tsx': layout(site, look)
});

/** Library files and pages of the parts. Pages may be written anew by v0 or the player; the rest works as it is. */
export function parts(kits: readonly Kit[], owner: string): Record<string, string> {
  const has = (kit: Kit): boolean => kits.includes(kit);
  return {
    ...(has('database') && {
      '/lib/db.ts': DB,
      '/lib/core-tables.ts': coreTables([...kits]),
      '/db/tables.ts': OWN_TABLES
    }),
    ...(has('comments') && { '/components/comments.tsx': COMMENTS }),
    ...(has('mail') && { '/lib/mail.ts': MAIL }),
    ...(has('auth') && {
      '/lib/crypto.ts': CRYPTO,
      '/lib/auth.ts': AUTH,
      '/lib/use-user.ts': USE_USER,
      '/app/api/auth/[action]/route.ts': AUTH_ROUTE,
      '/components/auth-form.tsx': FORM,
      '/app/sign-up/page.tsx': SIGN_UP,
      '/app/sign-in/page.tsx': SIGN_IN,
      '/app/forgot-password/page.tsx': FORGOT,
      '/app/reset-password/page.tsx': RESET,
      '/app/account/page.tsx': account(has('billing'))
    }),
    ...((has('billing') || has('shop')) && { '/lib/plans.ts': PLANS, '/lib/stripe.ts': STRIPE }),
    ...(['admin', 'shop', 'inbox'].some((kit) => has(kit as Kit)) && {
      '/lib/owner.ts': `/** Whose sign-in opens the pages of the owner. Only read on the server. */\nexport const ownerEmail = ${JSON.stringify(owner.toLowerCase())};\n`
    }),
    ...(has('inbox') && { '/lib/inbox.ts': INBOX, '/app/api/inbox/route.ts': INBOX_ROUTE }),
    ...(has('shop') && {
      '/lib/shop.ts': SHOP,
      '/app/api/shop/[action]/route.ts': SHOP_ROUTE,
      '/components/buy-button.tsx': BUY_BUTTON,
      '/app/thank-you/page.tsx': THANKS,
      '/app/orders/page.tsx': ORDERS
    }),
    ...(has('billing') && {
      '/app/api/billing/[action]/route.ts': billingRoute(has('shop')),
      '/lib/use-billing.ts': USE_BILLING,
      '/components/plan-button.tsx': PLAN_BUTTON,
      '/components/pricing-table.tsx': PRICING_TABLE,
      '/components/billing-panel.tsx': BILLING_PANEL,
      '/app/pricing/page.tsx': PRICING_PAGE
    }),
    ...(has('admin') && {
      '/app/api/admin/route.ts': ADMIN_ROUTE(has('billing')),
      '/app/admin/page.tsx': ADMIN_PAGE
    })
  };
}

const EXAMPLE: Record<string, string> = {
  TURSO_DATABASE_URL: '# Address of the database',
  STRIPE_SECRET_KEY: '# Stripe: the key payments are made with',
  RESEND_API_KEY: '# Mail for forgotten passwords'
};
/** `.env.example` from the names the code reads. */
export const envExample = (names: string[]): string =>
  names.map((name) => `${EXAMPLE[name] ? `${EXAMPLE[name]}\n` : ''}${name}=`).join('\n') + '\n';
