import google from '@/modules/google/module';
import web from '@/modules/web/module';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { Bench } from '@/os/bench';
import { deliverEmail, mail } from '@/world/comms';
import { change } from '@/modules/google/engine/actions';
import { createAlert } from '@/modules/google/engine/alerts';
import { currentGoogle, setPrefs } from '@/modules/google/engine/state';
import type { Email } from '@/contracts/comms';

const chart = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><rect width="640" height="400" fill="#101418"/><g stroke="#2b333b">${[80, 160, 240, 320].map((y) => `<path d="M40 ${y}h560"/>`).join('')}</g><path d="M40 330 C120 300 160 220 240 200 S380 150 440 120 S560 70 600 60" fill="none" stroke="#7cc7ff" stroke-width="5"/><path d="M40 340 C140 330 220 290 300 270 S480 230 600 210" fill="none" stroke="#ffb86b" stroke-width="5"/><text x="40" y="44" fill="#e3e3e3" font-family="sans-serif" font-size="22">Validation loss, runs 14 and 15</text></svg>`;

const receipt = `<table width="100%" cellpadding="0" cellspacing="0" style="background:#f6f6f6;font-family:Arial,sans-serif"><tr><td align="center" style="padding:24px"><table width="520" cellpadding="0" cellspacing="0" style="background:#ffffff;max-width:100%"><tr><td style="padding:28px 28px 8px;font-size:22px;color:#111111"><b>Receipt from Northline Coffee</b></td></tr><tr><td style="padding:0 28px;color:#666666;font-size:14px">Receipt #1042-7731</td></tr><tr><td style="padding:20px 28px;font-size:15px;color:#222222"><table width="100%"><tr><td>Flat white x2</td><td align="right">$11.00</td></tr><tr><td>Almond croissant</td><td align="right">$5.25</td></tr><tr><td style="border-top:1px solid #dddddd;padding-top:10px"><b>Total</b></td><td align="right" style="border-top:1px solid #dddddd;padding-top:10px"><b>$16.25</b></td></tr></table></td></tr><tr><td style="padding:0 28px 28px"><a href="https://example.com/receipt" style="background:#635bff;color:#ffffff;padding:11px 18px;border-radius:6px;text-decoration:none;display:inline-block;font-size:14px">View receipt</a></td></tr></table></td></tr></table>`;

async function seed(): Promise<void> {
  const params = new URLSearchParams(location.search);
  if (mail.get().items.length || params.has('empty')) return;
  const account = currentGoogle();
  if (!account) return;
  const now = clock.now();
  const set = (item: Email | null, patch: Partial<Email>): void => {
    if (item)
      change(
        [item.threadId],
        (m) => void Object.assign(m, patch),
        ({ id }) => id === item.id
      );
  };
  const old = (item: Email | null, ago: number, patch: Partial<Email> = {}): Email | null => {
    set(item, { at: now - ago, ...patch });
    return item;
  };
  await vfs.write('phone', '/Download/validation-loss.svg', chart);
  await vfs.write(
    'phone',
    '/Documents/eval-notes.md',
    '# Run 15\n\n- lower warmup\n- 2 epochs\n- loss 1.84\n'
  );

  setPrefs(account.id, {
    labels: [{ name: 'Hardware', color: '#146c2e' }, { name: 'Invoices', color: '#b06000' }, { name: 'Team' }]
  });
  const plan = deliverEmail({
    from: { name: 'Mina Okafor', email: 'mina.okafor@example.com' },
    subject: 'Fine-tuning plan for next week',
    text: 'Hi Alex,\n\nRun 15 finished overnight. The validation loss keeps falling where run 14 went flat, so the lower warmup was the right call.\n\nCan you look at the two curves and tell me whether we should spend the rest of the budget on a third seed or on the longer context? Notes are attached as well.\n\nMina',
    attachments: [
      {
        id: 'att1',
        name: 'validation-loss.svg',
        mime: 'image/svg+xml',
        sizeBytes: chart.length,
        url: 'vfs:phone:/Download/validation-loss.svg'
      },
      {
        id: 'att2',
        name: 'eval-notes.md',
        mime: 'text/markdown',
        sizeBytes: 54,
        url: 'vfs:phone:/Documents/eval-notes.md'
      }
    ],
    provenance: 'fictional'
  });
  old(plan, 40 * MINUTE, { important: true, labels: ['Team'] });
  old(
    deliverEmail({
      from: { name: 'Tobias Lindqvist', email: 'tobias@example.org' },
      subject: 'Re: Rack space in the shared office',
      text: 'Sounds good. The second shelf is free until March, and the outlet there has its own breaker.\n\nBring your own patch cables, ours are all in use.\n\nOn Mon, Dec 21, 2026 at 6:02 PM Alex Rivera <alex.rivera.sim@gmail.com> wrote:\n\n> Hi Tobias,\n>\n> would it be fine to leave a small server in the office for a few weeks?\n>\n> Alex',
      provenance: 'fictional'
    }),
    3 * HOUR,
    { labels: ['Hardware'] }
  );
  old(
    deliverEmail({
      from: { name: 'RunPod', email: 'billing@runpod.io' },
      brand: 'runpod',
      subject: 'Your balance is running low',
      text: 'Hi Alex,\n\nYour RunPod balance is $4.18. At your current usage of $2.69 per hour it lasts about 1 hour and 30 minutes. Pods are stopped when the balance reaches zero.\n\nAdd credits: https://www.runpod.io/console/user/billing\n\nRunPod',
      provenance: 'system'
    }),
    5 * HOUR
  );
  old(
    deliverEmail({
      from: { name: 'Northline Coffee', email: 'receipts@example.com' },
      subject: 'Your receipt from Northline Coffee #1042-7731',
      text: 'Total $16.25',
      html: receipt,
      category: 'updates',
      provenance: 'fictional'
    }),
    26 * HOUR,
    { read: true }
  );
  old(
    deliverEmail({
      from: { name: 'Hugging Face', email: 'website@huggingface.co' },
      brand: 'huggingface',
      subject: 'New comment on alex-rivera/tiny-reasoner',
      text: 'A user opened a discussion on your model.\n\nhttps://huggingface.co/alex-rivera/tiny-reasoner/discussions/1',
      category: 'social',
      provenance: 'system'
    }),
    7 * HOUR
  );
  old(
    deliverEmail({
      from: { name: 'Paper Lantern Books', email: 'news@example.net' },
      subject: 'Three shelves, one afternoon: our winter picks',
      text: 'Slow novels, short essays and one very good cookbook.\n\nhttps://example.net/winter',
      category: 'promotions',
      provenance: 'fictional'
    }),
    9 * HOUR
  );
  old(
    deliverEmail({
      from: { name: 'Corner Hardware', email: 'offers@example.net' },
      subject: '20% off all fans and filters until Sunday',
      text: 'Keep it cool this winter.',
      category: 'promotions',
      provenance: 'fictional'
    }),
    30 * HOUR
  );
  old(
    deliverEmail({
      from: { name: 'Priya Raman', email: 'priya.raman@example.com' },
      subject: 'Lunch on Thursday?',
      text: 'The noodle place next to the library has reopened. 12:30?\n\nPriya',
      provenance: 'fictional'
    }),
    2 * DAY,
    { read: true, starred: true }
  );
  old(
    deliverEmail({
      from: { name: 'Bay Area Compute Meetup', email: 'hello@example.org' },
      subject: 'Agenda and address for January 14',
      text: 'Doors open at 18:30. Two talks, then questions.\n\n1. Training on spot instances without losing your mind\n2. What we learned from 400 failed runs',
      provenance: 'fictional'
    }),
    4 * DAY,
    { read: true }
  );
  old(
    deliverEmail({
      from: { name: 'Account Desk', email: 'verify@secure-login.example' },
      subject: 'URGENT: verify your account within 24 hours',
      text: 'Dear costumer,\n\nwe detect strange login on you account. Verify password now or account is suspend.\n\nhttps://secure-login.example/verify',
      spam: true,
      provenance: 'fictional'
    }),
    6 * HOUR
  );
  createAlert('open weight models', 'day');
}

export default function GoogleBench(): React.JSX.Element {
  return <Bench modules={[google, web]} seed={seed} />;
}
