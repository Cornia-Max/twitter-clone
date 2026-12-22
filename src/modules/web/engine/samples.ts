/** Small but complete projects for the workbench and the tests. Never part of the app. */

const BARISTA_CSS = `:root { --ink: #22201c; --paper: #f6f1e7; --line: #d9cfbd; --red: #a4341f; }
* { box-sizing: border-box; margin: 0; }
body { font: 17px/1.6 Georgia, 'Times New Roman', serif; color: var(--ink); background: var(--paper); }
a { color: inherit; }
header { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; padding: 20px 24px; border-bottom: 1px solid var(--line); }
header strong { font-size: 20px; letter-spacing: -.01em; }
nav a { margin-left: 18px; text-underline-offset: 4px; }
main { max-width: 760px; margin: 0 auto; padding: 48px 24px 72px; }
h1 { font-size: clamp(34px, 7vw, 54px); line-height: 1.08; letter-spacing: -.02em; font-weight: 500; }
h2 { font-size: 22px; margin: 40px 0 12px; font-weight: 600; }
p { margin-top: 16px; }
.photo { width: 100%; margin-top: 32px; display: block; border: 1px solid var(--line); }
table { width: 100%; border-collapse: collapse; }
td { padding: 10px 0; border-bottom: 1px solid var(--line); }
td:last-child { text-align: right; font-variant-numeric: tabular-nums; }
form { display: grid; gap: 12px; margin-top: 16px; }
input, textarea, button { font: inherit; padding: 11px 12px; border: 1px solid var(--line); background: #fff; }
button { background: var(--red); color: #fff; border-color: var(--red); cursor: pointer; justify-self: start; padding-inline: 20px; }
#status { min-height: 1.6em; color: var(--red); }
footer { padding: 24px; border-top: 1px solid var(--line); font-size: 14px; }`;

const COURTYARD_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 380"><rect width="760" height="380" fill="#e7dcc6"/><rect y="250" width="760" height="130" fill="#b98d62"/><g fill="#22201c"><rect x="96" y="96" width="150" height="154"/><rect x="306" y="96" width="150" height="154"/><rect x="516" y="96" width="150" height="154"/></g><g fill="#f2c879"><rect x="106" y="106" width="62" height="134"/><rect x="174" y="106" width="62" height="134"/><rect x="316" y="106" width="62" height="134"/><rect x="384" y="106" width="62" height="134"/><rect x="526" y="106" width="62" height="134"/><rect x="594" y="106" width="62" height="134"/></g><g fill="#a4341f"><path d="M80 78h182l14 26H66zM290 78h182l14 26H276zM500 78h182l14 26H486z"/></g><g fill="#3c5a3c"><circle cx="60" cy="238" r="26"/><circle cx="700" cy="238" r="26"/></g><g fill="#fff"><ellipse cx="232" cy="306" rx="46" ry="9"/><ellipse cx="528" cy="314" rx="46" ry="9"/></g></svg>`;

/** A small business site in plain HTML with a form that posts to its own function. */
export const STATIC_SITE: Record<string, string> = {
  '/index.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="Coffee roasted on Tuesdays, poured every day from seven. 14 Alma Street.">
  <title>Alma Street Coffee</title>
  <link rel="stylesheet" href="css/site.css">
</head>
<body>
  <header><strong>Alma Street Coffee</strong><nav><a href="/">Shop</a><a href="menu.html">Menu</a><a href="#visit">Visit</a></nav></header>
  <main>
    <h1>We roast on Tuesdays. Come by on Wednesday.</h1>
    <p>One roaster, two baristas and a courtyard that gets the sun until four. Beans from three farms we have bought from since we opened.</p>
    <img class="photo" src="/img/courtyard.svg" alt="The shop front with three awnings">
    <h2 id="visit">Visit</h2>
    <p>14 Alma Street, open 7:00 to 16:00, closed on Mondays.</p>
    <h2>Order beans</h2>
    <p>Leave your address and we will write when the next roast is ready.</p>
    <form id="order"><input name="email" type="email" placeholder="you@example.com" required><button>Tell me</button></form>
    <p id="status" role="status"></p>
  </main>
  <footer>Questions? <a href="mailto:hello@almastreet.coffee">hello@almastreet.coffee</a></footer>
  <script src="js/order.js" defer></script>
</body>
</html>`,
  '/menu.html': `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Menu | Alma Street Coffee</title>
  <link rel="stylesheet" href="css/site.css">
</head>
<body>
  <header><strong>Alma Street Coffee</strong><nav><a href="/">Shop</a><a href="menu.html">Menu</a></nav></header>
  <main>
    <h1>Menu</h1>
    <table>
      <tr><td>Espresso</td><td>3.20</td></tr>
      <tr><td>Flat white</td><td>4.50</td></tr>
      <tr><td>Filter of the day</td><td>4.00</td></tr>
      <tr><td>Cardamom bun</td><td>4.25</td></tr>
    </table>
  </main>
</body>
</html>`,
  '/css/site.css': BARISTA_CSS,
  '/img/courtyard.svg': COURTYARD_SVG,
  '/js/order.js': `const form = document.getElementById('order');
const status = document.getElementById('status');
const known = localStorage.getItem('email');
if (known) status.textContent = 'You are on the list as ' + known + '.';
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  status.textContent = 'Sending...';
  const response = await fetch('/api/order', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: form.email.value })
  });
  const data = await response.json();
  if (response.ok) localStorage.setItem('email', form.email.value);
  status.textContent = response.ok ? data.message : data.error;
});`,
  '/api/order.js': `const orders = [];

export default function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  const { email } = req.body;
  if (!email?.includes('@')) return res.status(400).json({ error: 'That address does not look right.' });
  orders.push(email);
  console.log('new order', email, 'total', orders.length);
  res.status(200).json({ message: 'Thanks! We will write to ' + email + '.' });
}`
};

/** What "npm create vite" gives you, grown a little: React, a router, TypeScript, Tailwind and an API function. */
export const VITE_SITE: Record<string, string> = {
  '/package.json': JSON.stringify(
    {
      name: 'invoice-pilot',
      private: true,
      version: '0.1.0',
      type: 'module',
      scripts: { dev: 'vite', build: 'tsc -b && vite build' },
      dependencies: { react: '^19.1.0', 'react-dom': '^19.1.0', 'react-router-dom': '^7.6.0' },
      devDependencies: {
        '@tailwindcss/vite': '^4.1.0',
        '@vitejs/plugin-react': '^4.5.0',
        tailwindcss: '^4.1.0',
        typescript: '~5.8.0',
        vite: '^7.0.0'
      }
    },
    null,
    2
  ),
  '/vite.config.ts': `import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({ plugins: [react(), tailwindcss()], resolve: { alias: { '@': path.resolve(__dirname, './src') } } });`,
  '/vercel.json': `{ "rewrites": [{ "source": "/((?!api/).*)", "destination": "/index.html" }] }`,
  '/index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/icon.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Invoice Pilot</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>`,
  '/public/icon.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#0f766e"/><path d="M10 7h9l4 4v14H10z" fill="#fff"/><path d="M13 15h7M13 19h7" stroke="#0f766e" stroke-width="2"/></svg>`,
  '/src/main.tsx': `import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Home } from '@/pages/home';
import { Pricing } from '@/pages/pricing';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/pricing" element={<Pricing />} />
      <Route path="*" element={<p className="p-10">Nothing here.</p>} />
    </Routes>
  </BrowserRouter>
);`,
  '/src/index.css': `@import "tailwindcss";
@theme { --font-sans: 'Avenir Next', 'Segoe UI', system-ui, sans-serif; }`,
  '/src/layout.tsx': `import { Link, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';

export function Layout({ children }: { children: ReactNode }) {
  const location = useLocation();
  const link = (to: string) => (location.pathname === to ? 'text-teal-800 underline underline-offset-8' : 'text-stone-600 hover:text-stone-950');
  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <header className="mx-auto flex max-w-4xl items-center gap-6 px-6 py-5 text-[15px]">
        <img src="/icon.svg" alt="" className="size-7" />
        <span className="mr-auto font-semibold">Invoice Pilot</span>
        <Link to="/" className={link('/')}>Product</Link>
        <Link to="/pricing" className={link('/pricing')}>Pricing</Link>
      </header>
      <main className="mx-auto max-w-4xl px-6 pb-20 pt-10">{children}</main>
    </div>
  );
}`,
  '/src/pages/home.tsx': `import { useEffect, useState } from 'react';
import { Layout } from '@/layout';

interface Reminder { client: string; days: number; amount: string }

export function Home() {
  const [due, setDue] = useState<Reminder[] | null>(null);
  useEffect(() => {
    fetch('/api/reminders?limit=3').then((r) => r.json()).then(setDue);
  }, []);
  return (
    <Layout>
      <h1 className="max-w-2xl text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">Clients pay late. You should not have to ask twice.</h1>
      <p className="mt-5 max-w-xl text-lg text-stone-600">Invoice Pilot reads your open invoices, writes the reminder in your tone and stops the moment the money arrives.</p>
      <section className="mt-12 border-t border-stone-300">
        {due === null && <p className="py-4 text-stone-500">Loading reminders</p>}
        {due?.map((r) => (
          <div key={r.client} className="flex items-baseline justify-between border-b border-stone-200 py-4">
            <span className="font-medium">{r.client}</span>
            <span className="text-stone-500">{r.days} days late</span>
            <span className="tabular-nums">{r.amount}</span>
          </div>
        ))}
      </section>
    </Layout>
  );
}`,
  '/src/pages/pricing.tsx': `import { useState } from 'react';
import { Layout } from '@/layout';

export function Pricing() {
  const [clients, setClients] = useState(12);
  return (
    <Layout>
      <h1 className="text-4xl font-semibold tracking-tight">One price, by client</h1>
      <label className="mt-8 block text-stone-600">Clients you invoice: <b className="text-stone-900">{clients}</b>
        <input type="range" min={1} max={60} value={clients} onChange={(e) => setClients(Number(e.target.value))} className="mt-3 block w-full accent-teal-700" />
      </label>
      <p className="mt-8 text-5xl font-semibold tabular-nums">\${(clients * 1.5).toFixed(2)}<span className="text-lg font-normal text-stone-500"> a month</span></p>
      <a href="https://buy.stripe.com/test_pilot" className="mt-8 inline-block rounded-md bg-teal-700 px-5 py-3 font-medium text-white hover:bg-teal-800">Start with {clients} clients</a>
    </Layout>
  );
}`,
  '/api/reminders.ts': `import type { VercelRequest, VercelResponse } from '@vercel/node';
import { open } from './_data';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const limit = Number(req.query.limit ?? 10);
  console.log('listing', limit, 'for', process.env.WORKSPACE ?? 'demo');
  res.setHeader('cache-control', 's-maxage=60');
  res.json(open.slice(0, limit));
}`,
  '/api/_data.ts': `export const open = [
  { client: 'Northwind Studio', days: 21, amount: '$1,840.00' },
  { client: 'Harbor Dental', days: 9, amount: '$420.00' },
  { client: 'Lopez & Daughters', days: 4, amount: '$2,150.00' }
];`
};

/** App Router project with a dynamic route, a font, an async page and a route handler. */
export const NEXT_SITE: Record<string, string> = {
  '/package.json': JSON.stringify(
    {
      name: 'field-notes',
      version: '0.1.0',
      private: true,
      scripts: { dev: 'next dev', build: 'next build', start: 'next start' },
      dependencies: { next: '15.5.2', react: '19.1.0', 'react-dom': '19.1.0' }
    },
    null,
    2
  ),
  '/tsconfig.json': `{ "compilerOptions": { "paths": { "@/*": ["./*"] } } }`,
  '/app/layout.tsx': `import type { Metadata } from 'next';
import { Newsreader } from 'next/font/google';
import Link from 'next/link';
import './globals.css';

const serif = Newsreader({ subsets: ['latin'], variable: '--font-serif' });
export const metadata: Metadata = { title: { default: 'Field Notes', template: '%s | Field Notes' }, description: 'Birds of one valley, one page a week.' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={serif.variable}>
        <nav><Link href="/">Field Notes</Link><Link href="/about">About</Link></nav>
        {children}
      </body>
    </html>
  );
}`,
  '/app/globals.css': `body { margin: 0 auto; max-width: 640px; padding: 24px; font-family: var(--font-serif), Georgia, serif; font-size: 19px; line-height: 1.6; background: #fbfaf6; color: #1d2320; }
nav { display: flex; gap: 20px; margin-bottom: 48px; } a { color: #2f5d43; }
li { margin: 14px 0; }`,
  '/app/page.tsx': `import Link from 'next/link';
import { notes } from '@/lib/notes';

export default async function Page() {
  return (
    <main>
      <h1>Birds of one valley</h1>
      <ul>{notes.map((n) => <li key={n.slug}><Link href={\`/notes/\${n.slug}\`}>{n.title}</Link></li>)}</ul>
    </main>
  );
}`,
  '/app/about/page.tsx': `export const metadata = { title: 'About' };
export default function About() { return <main><h1>About</h1><p>Written on Sundays.</p></main>; }`,
  '/app/notes/[slug]/page.tsx': `import { notFound } from 'next/navigation';
import { notes } from '@/lib/notes';
import { Likes } from './likes';

export async function generateMetadata({ params }) { const { slug } = await params; return { title: notes.find((n) => n.slug === slug)?.title }; }

export default async function Note({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const note = notes.find((n) => n.slug === slug);
  if (!note) notFound();
  return <article><h1>{note.title}</h1><p>{note.text}</p><Likes slug={slug} /></article>;
}`,
  '/app/notes/[slug]/likes.tsx': `'use client';
import { useEffect, useState } from 'react';
export function Likes({ slug }: { slug: string }) {
  const [likes, setLikes] = useState<number>();
  useEffect(() => { fetch(\`/api/likes/\${slug}\`).then((r) => r.json()).then((d) => setLikes(d.likes)); }, [slug]);
  return <button onClick={async () => setLikes((await (await fetch(\`/api/likes/\${slug}\`, { method: 'POST' })).json()).likes)}>{likes ?? '...'} likes</button>;
}`,
  '/app/api/likes/[slug]/route.ts': `import { NextResponse } from 'next/server';
const likes = new Map<string, number>();
type Context = { params: Promise<{ slug: string }> };
export async function GET(_: Request, { params }: Context) { const { slug } = await params; return NextResponse.json({ likes: likes.get(slug) ?? 0 }); }
export async function POST(_: Request, { params }: Context) { const { slug } = await params; likes.set(slug, (likes.get(slug) ?? 0) + 1); return NextResponse.json({ likes: likes.get(slug) }); }`,
  '/lib/notes.ts': `export const notes = [
  { slug: 'dipper', title: 'The dipper under the bridge', text: 'It walks along the bed of the stream, against the current, looking for caddis larvae.' },
  { slug: 'siskin', title: 'Siskins in the alders', text: 'Forty of them, upside down, dropping seeds on the snow.' }
];`
};
