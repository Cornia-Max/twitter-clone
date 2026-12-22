import { useEffect, useRef, useState } from 'react';
import { callAsMerchant } from '../../../engine/api/server';
import { useDashboard } from '../live';
import { pretty } from './parts';

const CHARGE =
  'amount=2000&currency=usd&payment_method=pm_card_visa&confirm=true&description=(created+by+Stripe+CLI)';
/** What the CLI does to make an event happen for real, in test mode. */
const FIXTURES: Record<string, [string, string]> = {
  'payment_intent.succeeded': ['/v1/payment_intents', CHARGE],
  'charge.succeeded': ['/v1/payment_intents', CHARGE],
  'payment_intent.created': ['/v1/payment_intents', 'amount=2000&currency=usd'],
  'payment_intent.payment_failed': [
    '/v1/payment_intents',
    CHARGE.replace('pm_card_visa', 'pm_card_visa_chargeDeclined')
  ],
  'charge.failed': ['/v1/payment_intents', CHARGE.replace('pm_card_visa', 'pm_card_visa_chargeDeclined')],
  'charge.dispute.created': ['/v1/payment_intents', CHARGE.replace('pm_card_visa', 'pm_card_createDispute')],
  'customer.created': ['/v1/customers', 'description=(created+by+Stripe+CLI)'],
  'product.created': ['/v1/products', 'name=myproduct'],
  'price.created': ['/v1/prices', 'unit_amount=1500&currency=usd&product_data[name]=myproduct'],
  'coupon.created': ['/v1/coupons', 'percent_off=25&duration=once']
};

/** `stripe customers create --email=a@b.c` as the request the CLI would send. */
export function parseCommand(
  line: string
): { method: string; path: string; form: string } | { error: string } | { trigger: string } {
  const words = [...line.matchAll(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)].map(([w]) => w.replace(/["']/g, ''));
  if (words[0] === 'stripe') words.shift();
  const [first, ...rest] = words;
  if (!first) return { error: '' };
  if (first === 'trigger')
    return FIXTURES[rest[0]]
      ? { trigger: rest[0] }
      : {
          error: `The event \`${rest[0] ?? ''}\` cannot be triggered here. Try ${Object.keys(FIXTURES).slice(0, 4).join(', ')}.`
        };
  const args: string[] = [];
  const form = new URLSearchParams();
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i];
    if (word === '-d' || word === '--data') {
      const [key, ...value] = (rest[++i] ?? '').split('=');
      form.append(key, value.join('='));
    } else if (word.startsWith('--')) {
      const [name, ...value] = word.slice(2).split('=');
      form.append(
        name.replace(/-/g, '_').replace(/\.(\w+)/g, '[$1]'),
        value.length ? value.join('=') : (rest[++i] ?? 'true')
      );
    } else args.push(word);
  }
  if (['get', 'post', 'delete'].includes(first))
    return {
      method: first.toUpperCase(),
      path: args[0]?.startsWith('/') ? args[0] : `/v1/${args[0] ?? ''}`,
      form: form.toString()
    };
  const resource = first === 'checkout' || first === 'billing' ? `${first}/${args.shift() ?? ''}` : first;
  const [action, id, ...extra] = args;
  const base = `/v1/${resource}`;
  if (!action)
    return {
      error: `Usage: stripe ${first} <list | create | retrieve | update | delete> [id] [--param=value]`
    };
  if (action === 'list') return { method: 'GET', path: base, form: form.toString() };
  if (action === 'create') return { method: 'POST', path: base, form: form.toString() };
  if (!id) return { error: `stripe ${first} ${action}: an ID is required.` };
  if (action === 'retrieve') return { method: 'GET', path: `${base}/${id}`, form: form.toString() };
  if (action === 'update') return { method: 'POST', path: `${base}/${id}`, form: form.toString() };
  if (action === 'delete' || (action === 'cancel' && first === 'subscriptions'))
    return { method: 'DELETE', path: `${base}/${id}`, form: form.toString() };
  if (extra.length) return { error: `Unknown command "${action}" for "stripe ${first}"` };
  return { method: 'POST', path: `${base}/${id}/${action}`, form: form.toString() };
}

const HELP = `Commands
  stripe customers list --limit=3
  stripe products create --name="Pro plan"
  stripe prices create --product=prod_… --unit_amount=2000 --currency=usd
  stripe payment_intents retrieve pi_…
  stripe checkout sessions create --mode=payment -d "line_items[0][price]=price_…" -d "line_items[0][quantity]=1"
  stripe get /v1/balance
  stripe trigger payment_intent.succeeded
  clear`;

export function ShellTab(): React.JSX.Element {
  const { live } = useDashboard();
  const [lines, setLines] = useState<{ kind: 'in' | 'out' | 'bad'; text: string }[]>([
    {
      kind: 'out',
      text: `Welcome to the Stripe Shell!\n\nStripe Shell is a browser-based shell with the Stripe CLI pre-installed. ${live ? 'You are in live mode: only read requests are allowed.' : 'You are in test mode.'}\n\n- Type \`help\` to see commands`
    }
  ]);
  const [text, setText] = useState('');
  const [past, setPast] = useState<string[]>([]);
  const [at, setAt] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => void end.current?.scrollIntoView({ block: 'nearest' }), [lines]);
  const run = async (line: string): Promise<void> => {
    setText('');
    if (line) setPast([...past, line]);
    setAt(past.length + 1);
    if (line === 'clear') return setLines([]);
    const print = (kind: 'out' | 'bad', out: string): void =>
      setLines((all) => [...all, { kind: 'in', text: line }, ...(out ? [{ kind, text: out }] : [])]);
    if (line === 'help' || line === 'stripe' || line === 'stripe help') return print('out', HELP);
    const command = parseCommand(line);
    if ('error' in command) return print('bad', command.error);
    if ('trigger' in command) {
      if (live) return print('bad', 'stripe trigger only works in test mode.');
      await callAsMerchant(false, 'POST', ...FIXTURES[command.trigger]);
      return print('out', `Trigger succeeded! Check dashboard for event details.`);
    }
    if (live && command.method !== 'GET')
      return print(
        'bad',
        'The Stripe Shell is read-only in live mode. Switch to test mode, or use the API with your secret key.'
      );
    const response = await callAsMerchant(live, command.method, command.path, command.form);
    print(response.status < 400 ? 'out' : 'bad', pretty(response.body));
  };
  return (
    <div
      className='h-full overflow-y-auto p-4 font-mono text-[13px] leading-5 text-[#d3d8e0]'
      onClick={() => !getSelection()?.toString() && input.current?.focus()}
    >
      {lines.map((l, i) => (
        <pre
          key={i}
          className={`whitespace-pre-wrap ${l.kind === 'bad' ? 'text-[#ff8097]' : l.kind === 'in' ? 'text-white' : ''} mb-1`}
        >
          {l.kind === 'in' ? <span className='text-[#7f75ff]'>$ </span> : null}
          {l.text}
        </pre>
      ))}
      <form
        className='flex gap-2'
        onSubmit={(e) => {
          e.preventDefault();
          void run(text.trim());
        }}
      >
        <span className='text-[#7f75ff]'>$</span>
        <input
          ref={input}
          autoFocus
          aria-label='Command'
          autoComplete='off'
          autoCapitalize='off'
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            const next = Math.max(0, Math.min(past.length, at + (e.key === 'ArrowUp' ? -1 : 1)));
            setAt(next);
            setText(past[next] ?? '');
          }}
          className='flex-1 bg-transparent text-white outline-none'
        />
      </form>
      <div ref={end} />
    </div>
  );
}
