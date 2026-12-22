import { json } from './types';
import type { Template } from './types';

const PLANS = `export interface Plan {
  name: string;
  price: number;
  line: string;
  features: string[];
  /** A Stripe payment link. Create one per plan in the Stripe dashboard. */
  link?: string;
}

export const plans: Plan[] = [
  { name: 'Free', price: 0, line: 'For trying it on your own.', features: ['1 project', '7 days of history'] },
  {
    name: 'Pro',
    price: 19,
    line: 'For people who use it every day.',
    features: ['Unlimited projects', '1 year of history', 'Answers by email within a day'],
    link: import.meta.env.VITE_STRIPE_PAYMENT_LINK
  }
];
`;

const APP = `import { Pricing } from './pricing';
import { Signup } from './signup';

const PARTS = [
  ['Collect', 'Forms, imports and an API put everything in one list.'],
  ['Sort', 'Rules you write once decide what needs an answer today.'],
  ['Answer', 'Replies go out from your own address and stay attached to the item.']
];

export function App() {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="mx-auto flex max-w-5xl items-center gap-6 px-6 py-5">
        <a href="/" className="mr-auto flex items-center gap-2.5 font-semibold"><img src="/icon.svg" alt="" className="size-7" />Your SaaS</a>
        <a href="#pricing" className="text-slate-600 hover:text-slate-900">Pricing</a>
        <a href="#start" className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700">Start free</a>
      </header>
      <main>
        <section className="mx-auto max-w-5xl px-6 pb-20 pt-16">
          <h1 className="max-w-3xl text-5xl font-semibold leading-[1.05] tracking-tight text-balance sm:text-6xl">Tell them which hour of their week comes back.</h1>
          <p className="mt-6 max-w-xl text-lg text-slate-600">Name the job your product takes over. Replace this text in src/app.tsx.</p>
          <Signup />
        </section>
        <section className="border-y border-slate-200 bg-slate-50">
          <div className="mx-auto grid max-w-5xl gap-10 px-6 py-16 sm:grid-cols-3">
            {PARTS.map(([title, text]) => (
              <div key={title}>
                <h2 className="text-xl font-semibold">{title}</h2>
                <p className="mt-2 text-slate-600">{text}</p>
              </div>
            ))}
          </div>
        </section>
        <Pricing />
      </main>
      <footer className="mx-auto max-w-5xl px-6 py-10 text-slate-500">Questions? <a className="underline" href="mailto:hello@example.com">hello@example.com</a></footer>
    </div>
  );
}
`;

const PRICING = `import { plans } from './plans';

export function Pricing() {
  return (
    <section id="pricing" className="mx-auto max-w-5xl px-6 py-20">
      <h2 className="text-3xl font-semibold tracking-tight">Pricing</h2>
      <div className="mt-10 grid gap-6 sm:grid-cols-2">
        {plans.map((plan) => (
          <div key={plan.name} className={\`rounded-2xl border p-7 \${plan.price ? 'border-indigo-600 ring-1 ring-indigo-600' : 'border-slate-200'}\`}>
            <h3 className="text-lg font-semibold">{plan.name}</h3>
            <p className="mt-1 text-slate-600">{plan.line}</p>
            <p className="mt-6 text-5xl font-semibold tracking-tight tabular-nums">\${plan.price}<span className="text-base font-normal text-slate-500"> per month</span></p>
            <ul className="mt-6 space-y-2 text-slate-700">{plan.features.map((feature) => <li key={feature} className="border-t border-slate-100 pt-2">{feature}</li>)}</ul>
            {plan.price === 0 ? (
              <a href="#start" className="mt-8 block rounded-lg border border-slate-300 py-3 text-center font-medium hover:bg-slate-50">Start free</a>
            ) : plan.link ? (
              <a href={plan.link} className="mt-8 block rounded-lg bg-indigo-600 py-3 text-center font-medium text-white hover:bg-indigo-700">Buy {plan.name}</a>
            ) : (
              <p className="mt-8 rounded-lg bg-amber-50 px-4 py-3 text-center text-amber-900">Set VITE_STRIPE_PAYMENT_LINK to sell this plan.</p>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
`;

const SIGNUP = `import { useState } from 'react';
import type { FormEvent } from 'react';

export function Signup() {
  const [status, setStatus] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const response = await fetch('/api/signup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: new FormData(form).get('email') })
    }).catch(() => null);
    const data = await response?.json().catch(() => null);
    setStatus(data?.message ?? 'That did not work. Please try again.');
    if (response?.ok) form.reset();
  };
  return (
    <form id="start" onSubmit={submit} className="mt-9 max-w-md">
      <div className="flex gap-2">
        <input name="email" type="email" required aria-label="Email" placeholder="you@company.com" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-4 py-3" />
        <button className="rounded-lg bg-indigo-600 px-5 font-medium text-white hover:bg-indigo-700">Start free</button>
      </div>
      <p role="status" className="mt-3 min-h-6 text-slate-600">{status}</p>
    </form>
  );
}
`;

export const saas: Template = {
  id: 'saas-landing',
  name: 'SaaS Landing with Stripe',
  description: 'React and Tailwind: signup form, two plans and a Stripe payment link.',
  framework: 'Vite',
  useCase: 'SaaS',
  env: [
    {
      key: 'VITE_STRIPE_PAYMENT_LINK',
      hint: 'Payment link of the Pro plan. Create it in the Stripe dashboard under Payment Links; you can add it later.',
      placeholder: 'https://buy.stripe.com/...'
    }
  ],
  tint: ['#ffffff', '#4f46e5'],
  files: {
    '/package.json': json({
      name: 'saas-landing',
      private: true,
      version: '0.1.0',
      type: 'module',
      scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' },
      dependencies: { react: '^19.1.0', 'react-dom': '^19.1.0' },
      devDependencies: {
        '@tailwindcss/vite': '^4.1.0',
        '@vitejs/plugin-react': '^4.5.0',
        tailwindcss: '^4.1.0',
        typescript: '~5.8.0',
        vite: '^7.0.0'
      }
    }),
    '/vite.config.ts': `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({ plugins: [react(), tailwindcss()] });
`,
    '/index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/icon.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Your SaaS</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
    '/public/icon.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#4f46e5"/><path d="M9 20.5h9M9 15.5h14M9 10.5h11" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>`,
    '/src/main.tsx': `import { createRoot } from 'react-dom/client';
import { App } from './app';
import './index.css';

createRoot(document.getElementById('root')!).render(<App />);
`,
    '/src/index.css': `@import "tailwindcss";\n`,
    '/src/app.tsx': APP,
    '/src/plans.ts': PLANS,
    '/src/pricing.tsx': PRICING,
    '/src/signup.tsx': SIGNUP,
    '/api/signup.ts': `import type { VercelRequest, VercelResponse } from '@vercel/node';

export default function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ message: 'Use POST.' });
  const email = String(req.body?.email ?? '').trim();
  if (!email.includes('@')) return res.status(400).json({ message: 'That address does not look right.' });
  console.log('signup', email);
  return res.status(200).json({ message: \`Welcome. We will write to \${email}.\` });
}
`,
    '/README.md': `# SaaS landing\n\nReact, Tailwind and one function.\n\n1. Create a payment link in Stripe.\n2. Add it as \`VITE_STRIPE_PAYMENT_LINK\` and redeploy. Variables that start with \`VITE_\` are built into the page.\n3. Change plans and prices in \`src/plans.ts\`.\n`
  }
};
