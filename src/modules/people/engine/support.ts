import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actorCard, getActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { deliverEmail, mail, playerEmail, sendEmail } from '@/world/comms';
import { activeEmployees, currentCompany } from '@/world/company';
import { trueNumbers } from './facts';
import { skillOf } from './pay';
import { staffText } from './situation';
import { isOfficeTime, nextOfficeTime } from './worktime';
import type { Actor } from '@/contracts/actors';
import type { Email } from '@/contracts/comms';
import type { Employee } from '@/contracts/company';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { Delivery, Job } from './results';

/* The people who look after customers read what comes to the addresses of the company, answer it, and bring the rest to the player. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'people.inbox': Record<string, never>;
  }
}

const SUPPORT = `Somebody on a small team looks after what people write to the company. They go through the mail that waits and deal with each one the way this person would on this day, with their knowledge, their patience and their mood.
answer: the whole mail as it is sent, in their own words, without a signature. It deals with what was really asked. They know the company's own website by heart and answer from it. What neither it nor the company's data says they do not know: they ask back, or say that they will find out.
They can decide the small things of their job alone. What costs real money, binds the company, or is meant for the boss in person (investors, press, lawyers, authorities, job offers) is not theirs: those get no answer from them, or only that it has been passed on.
Junk and mail that wants nothing gets no answer. Private post of the boss (a bill, a debt, a court case or a letter that has nothing to do with the company) is none of their business: they leave it and do not speak of it.
to_boss: what they tell the boss in the chat of the team, in one to four sentences, because he has to decide something, because it keeps coming up, or because it is serious. Usually empty: nobody reports a mail they have dealt with.`;

const isShared = (address: string): boolean => {
  const domain = currentCompany()?.domain?.toLowerCase();
  const wanted = address.toLowerCase();
  return !!domain && wanted.endsWith(`@${domain}`) && wanted !== playerEmail()?.email.toLowerCase();
};

/** The company's address a conversation came in on, when it is not the player's own. */
function sharedAddress(threadId: string): string | undefined {
  for (const m of mail.get().items)
    if (m.threadId === threadId && m.folder !== 'sent')
      for (const { email } of m.to) if (isShared(email)) return email;
  return undefined;
}

/** Unanswered mail of the last two weeks. `shared`: only what came to an address of the company. */
function waitingMail(shared: boolean): Email[] {
  const all = mail.get().items;
  const staff = new Set(activeEmployees().map((e) => getActor(e.actorId)?.handles.email));
  return all
    .filter(
      (m) =>
        m.folder === 'inbox' &&
        clock.now() - m.at < 14 * DAY &&
        m.category !== 'promotions' &&
        !staff.has(m.from.email) &&
        (sharedAddress(m.threadId) || (!shared && m.provenance === 'fictional')) &&
        !all.some((o) => o.threadId === m.threadId && o.at > m.at)
    )
    .slice(0, 8);
}

/** The company's own site as a visitor finds it now. */
async function ownSite(): Promise<string> {
  const domain = currentCompany()?.domain;
  const shows =
    domain &&
    (await tryService('web')
      ?.read(`https://${domain}/`)
      .catch(() => null));
  return shows ? `<our_website address="https://${domain}">\n${shows.slice(0, 5000)}\n</our_website>` : '';
}

/** How much mail from outside nobody has answered. */
export const unanswered = (): number => waitingMail(false).length;

/** The name at the end is added to every mail; some write it themselves as well. */
function unsigned(answer: string, name: string, company: string): string {
  const lines = answer.trim().split('\n');
  const isName = (line: string): boolean =>
    [name, company, name.split(' ')[0], `${name}, ${company}`, `${name} ${company}`, ''].includes(
      line.trim().replace(/^[-–—]\s*|,$/g, '')
    );
  while (lines.length > 1 && isName(lines.at(-1)!)) lines.pop();
  return lines.join('\n');
}

async function goThrough(input: {
  waiting: Email[];
  actor: Actor;
  who: string;
  task?: string;
}): Promise<{ toBoss: string; meant: boolean }> {
  const { waiting, actor } = input;
  const all = mail.get().items;
  const refs = waiting.map((_, i) => `m${i + 1}`) as [string, ...string[]];
  const { asked, answers, to_boss } = await brain.json({
    task: 'people.support',
    lane: 'react',
    system: SUPPORT,
    prompt: [
      worldBrief({ insider: true, news: 0 }),
      input.who,
      `<company>\n${trueNumbers()}\n</company>`,
      await ownSite(),
      ...waiting.map((m, i) => {
        const before = all
          .filter((o) => o.threadId === m.threadId && o.id !== m.id)
          .sort((a, b) => a.at - b.at)
          .slice(-4)
          .map((o) => `${oneLine(o.from.name)}: ${quoted(o.text.slice(0, 500))}`);
        return `<${refs[i]} from="${oneLine(m.from.name)}" to="${m.to[0]?.email ?? ''}" subject="${oneLine(m.subject)}">\n${before.length ? `Earlier in this conversation:\n${before.join('\n')}\n---\n` : ''}${quoted(m.text.slice(0, 1500))}\n</${refs[i]}>`;
      }),
      input.task ?? ''
    ].join('\n'),
    schema: z.object({
      asked: z
        .boolean()
        .describe(
          'false when the boss asked for something else than going through this mail, like a text to be written: then nothing else is filled in'
        ),
      answers: z.array(z.object({ ref: z.enum(refs), answer: z.string() })),
      to_boss: z.string()
    }),
    maxTokens: 3500
  });
  if (input.task && !asked) return { toBoss: '', meant: false };
  const company = currentCompany()?.name ?? '';
  for (const { ref, answer } of answers) {
    const m = waiting[refs.indexOf(ref)];
    const from = m && sharedAddress(m.threadId);
    if (!m || !answer.trim()) continue;
    sendEmail({
      ...(from && { from: { name: `${actor.name}${company ? `, ${company}` : ''}`, email: from } }),
      to: [m.from],
      subject: /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`,
      text: `${unsigned(answer, actor.name, company)}\n\n${actor.name}${company ? `\n${company}` : ''}`,
      threadId: m.threadId
    });
  }
  return { toBoss: to_boss.trim(), meant: true };
}

/** The player asked somebody to answer what is waiting. Null when that is not what the task is, or nothing waits. */
export async function answerMail({ item, actor, employee }: Job): Promise<Delivery | null> {
  if (!/mail|inbox|customer|ticket|answer|repl/i.test(`${item.title} ${item.detail}`)) return null;
  const waiting = waitingMail(false);
  if (!waiting.length) return null;
  const { toBoss, meant } = await goThrough({
    waiting,
    actor,
    who: `<person>\n${actorCard(actor)}\n${staffText(employee.actorId) ?? ''}\n</person>`,
    task: `The boss asked for this: ${oneLine(item.title)}\n${quoted(item.detail)}\nIf that is about this mail, to_boss is not empty this time: what was there, what they did, what is left.`
  });
  if (!meant) return null;
  return { report: toBoss, files: [] };
}

const caresFor = (): Employee[] =>
  activeEmployees().filter((e) => e.status === 'active' && skillOf(e.title, e.department) === 'support');

function lookSoon(at: Ms): void {
  const start = isOfficeTime(at) ? at : nextOfficeTime(at);
  // They look every now and then, not at each mail.
  schedule(
    'people.inbox',
    {},
    { at: start + rng(`inbox:${start}`).float(12, 55) * MINUTE, key: 'people:inbox' }
  );
}

export const startSupport = (): Unsubscribe[] => [
  bus.on('mail.received', (m) => {
    if (m.folder === 'inbox' && m.to.some(({ email }) => isShared(email)) && caresFor().length)
      lookSoon(m.at);
  }),
  onTask('people.inbox', async (_, task) => {
    const team = caresFor();
    const waiting = waitingMail(true);
    if (!team.length || !waiting.length) return;
    if (!brainAvailable('react')) return { retryIn: HOUR };
    const e = rng(`inbox:${task.at}`).pick(team);
    const actor = getActor(e.actorId);
    if (!actor) return;
    try {
      const { toBoss } = await goThrough({
        waiting,
        actor,
        who: `<person>\n${actorCard(actor)}\n${staffText(actor.id) ?? ''}\n</person>`
      });
      if (!toBoss || (await tryService('teamRoom')?.say(e.id, 'support', toBoss, task.at))) return;
      deliverEmail({
        from: { name: actor.name, email: actor.handles.email ?? '' },
        actorId: actor.id,
        subject: 'From the support inbox',
        text: `${toBoss}\n\n${actor.name.split(' ')[0]}`,
        category: 'primary',
        provenance: 'fictional',
        at: task.at
      });
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 3 * DAY) return { retryIn: 20 * MINUTE };
      throw error;
    }
  })
];
