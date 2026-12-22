import { clock, DAY, HOUR } from '@/kernel/clock';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { BrainError } from '@/brain';
import { deliverEmail, handleMailTo, mail } from '@/world/comms';
import { askDesk } from '@/world/desks';
import { chaos } from '@/kernel/rng';
import { counter, courtAction, restoreIfReworked, settleIfChanged, submit, withdraw } from './flow';
import { HOUSES, houseOf, isAbout, type House } from './houses';
import { standing } from './papers';
import {
  counterFrom,
  looksLikeCounter,
  looksLikeNotice,
  missingInCounter,
  missingInNotice,
  noticeFrom,
  urlsIn
} from './statute';
import { allCases, isOver, move } from './state';
import type { Email } from '@/contracts/comms';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { TakedownCase } from '@/contracts/takedowns';

/* Mail to the copyright addresses of the platforms. Whatever holds what the law asks works, in anybody's own words. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'takedowns.mail': { house: string; mailId: Id };
  }
}

function reply(house: House, to: Email, text: string, number?: string): void {
  deliverEmail({
    from: { name: house.sender, email: house.mail[0] },
    to: to.from,
    subject: /^re:/i.test(to.subject) ? to.subject : `Re: ${to.subject}${number ? ` [${number}]` : ''}`,
    text,
    brand: house.service,
    threadId: to.threadId,
    important: true,
    provenance: 'simulated'
  });
}

const list = (items: string[]): string => items.map((item) => `- ${item}`).join('\n');

/** The part somebody wrote now, without the quoted mail below it. */
export const freshPart = (text: string): string =>
  text
    .split(/\n(?:On .{8,120} wrote:|-{2,} ?Original Message ?-{2,}|From: .+\nSent: )/)[0]
    .split('\n')
    .filter((row) => !row.startsWith('>'))
    .join('\n')
    .trim();

/** Everything the player wrote in this conversation: a second mail may complete the first. */
const wholeLetter = (email: Email): string =>
  mail
    .get()
    .items.filter((m) => m.threadId === email.threadId && m.provenance === 'player' && m.at <= email.at)
    .sort((a, b) => a.at - b.at)
    .map((m) => freshPart(m.text))
    .join('\n\n');

function caseFor(house: House, email: Email): TakedownCase | undefined {
  const here = allCases().filter((c) => c.platform === house.id && c.playerIs);
  const text = `${email.subject}\n${email.text}`;
  const urls = urlsIn(text);
  return (
    here.find((c) => c.threadId === email.threadId) ??
    here.find((c) => text.includes(c.number)) ??
    here.find((c) => !isOver(c.stage) && urls.some((url) => url.replace(/\/$/, '') === c.material.url))
  );
}

/** They say that they dealt with it. A question why something was removed is not that. */
const TOOK_OUT =
  /\b(?:i|we)(?:['’]ve| have)? (?:now |already |just )*(?:changed|removed|deleted|fixed|replaced|rewr[oi]t\w*|updated|took|taken)\b|\b(?:is|are|has been|have been|was|were) (?:now |already )*(?:gone|deleted|replaced|rewritten|taken out)\b/i;

/** Reads one mail. Returns false when it is neither a notice nor a counter-notice nor about a case that moves. */
export async function readMail(house: House, email: Email): Promise<boolean> {
  const latest = freshPart(email.text);
  const letter = { text: wholeLetter(email) || latest, name: email.from.name, email: email.from.email };
  const about = (url: string): boolean => isAbout(house, url);
  const item = caseFor(house, email);

  if (item?.playerIs === 'host' && item.stage === 'received') {
    schedule(
      'takedowns.read',
      { id: item.id, instruction: latest },
      { in: HOUR, key: `takedowns.read:${item.id}` }
    );
    reply(house, email, 'Thank you. The team takes care of it today and confirms here what was done.');
    return true;
  }

  if (item?.playerIs === 'uploader' && !isOver(item.stage)) {
    if (looksLikeCounter(letter.text) && item.stage === 'removed') {
      const form = counterFrom(letter, about);
      // They answer our own mail about it, so what was removed is no question.
      if (!form.urls.length) form.urls = [item.material.url];
      const missing = missingInCounter(form);
      if (!missing.length) counter(item.id, form);
      else
        reply(
          house,
          email,
          `Thank you for your message about ${item.material.url}. We cannot process it as a counter-notice yet. The law (17 U.S.C. 512(g)(3)) also requires:\n\n${list(missing)}\n\nYou can reply with the missing parts. You do not have to repeat the rest.`
        );
      return true;
    }
    if (item.stage === 'removed' && TOOK_OUT.test(latest)) {
      const back = await restoreIfReworked(item.id);
      if (back === undefined) return false;
      if (!back)
        reply(
          house,
          email,
          `We looked at the newest version of ${item.material.url} and the material that ${item.claimant.name} reported is still in it, so access stays disabled. Please publish a version without it and tell us, or send a counter-notice if you believe that this is a mistake.`
        );
      return true;
    }
    if (item.stage === 'notified' || item.stage === 'received') {
      if (await settleIfChanged(item.id, clock.now(), true)) return true;
      if (/\b(?:changed|removed|deleted|fixed|updated|added|done)\b/i.test(latest)) {
        reply(
          house,
          email,
          `We looked at ${item.material.url} again and could not find a change. Please check that your changes are published, and tell us.`
        );
        return true;
      }
    }
    return false;
  }

  if (item?.playerIs === 'claimant' && !isOver(item.stage)) {
    if (
      /\b(?:withdraw|retract|take back|cancel) (?:my |the |this )?(?:notice|claim|complaint|report|dmca)/i.test(
        latest
      )
    ) {
      await withdraw(item.id, latest.slice(0, 400));
      return true;
    }
    if (item.stage === 'countered') {
      const files = tryService('law')?.cases() ?? [];
      const file = files.find(
        (c) =>
          c.playerIs === 'plaintiff' &&
          c.defendant.actorId === item.uploader.actorId &&
          !!c.filedAt &&
          c.stage !== 'closed'
      );
      if (file) return courtAction(item.id, file.id);
      if (/\b(?:court|lawsuit|sued?|filed|complaint|docket|attorney|lawyer)\b/i.test(latest)) {
        reply(
          house,
          email,
          `We could not find a filed action against ${item.uploader.name}. Please send us the case number after the complaint has been filed with the court. A letter from a lawyer or the intention to sue is not enough. Without it the content is made available again on the date we gave you.`
        );
        return true;
      }
    }
    if (item.stage === 'returned' && item.notice) {
      move(
        item.id,
        {
          stage: 'received',
          missing: undefined,
          dueAt: undefined,
          notice: {
            ...item.notice,
            claim: `${item.notice.claim}\n\n${latest}`.slice(0, 4000),
            urls: [...new Set([...urlsIn(latest).filter(about), ...item.notice.urls])],
            workUrl: urlsIn(latest).find((url) => !about(url)) ?? item.notice.workUrl
          }
        },
        { at: clock.now(), by: 'claimant', title: 'More information', text: latest }
      );
      schedule('takedowns.read', { id: item.id }, { in: 5 * HOUR, key: `takedowns.read:${item.id}` });
      return true;
    }
    return false;
  }

  if (looksLikeCounter(latest)) {
    reply(
      house,
      email,
      'We could not find content of yours that was removed because of a notice. Please send the reference number of our message, or the address where the content was.'
    );
    return true;
  }
  if (looksLikeNotice(letter.text)) {
    const form = noticeFrom(letter, about);
    const missing = missingInNotice(form);
    if (!missing.length) {
      submit({ platform: house.id, form, threadId: email.threadId });
      return true;
    }
    reply(
      house,
      email,
      `Thank you for your message. It is not a complete copyright notice yet, so we cannot act on it. The law (17 U.S.C. 512(c)(3)) also requires:\n\n${list(missing)}\n\nReply with the missing parts${house.form ? `, or use our form: ${house.form}` : ''}. Please consider before that whether the use could be fair use. Knowingly false statements can make you liable for damages.\n\n${house.guide}`
    );
    return true;
  }
  return false;
}

/** Everything else is a conversation with the people behind the address. */
async function talk(house: House, email: Email): Promise<void> {
  const thread = mail
    .get()
    .items.filter((m) => m.threadId === email.threadId && m.folder !== 'drafts')
    .sort((a, b) => a.at - b.at)
    .slice(-8);
  const cases = allCases().filter((c) => c.platform === house.id && c.playerIs);
  const answer = await askDesk(
    {
      id: `takedowns.${house.id}`,
      org: house.name,
      addresses: house.mail,
      role: `${house.rules} They answer mail about notices and counter-notices, explain the steps and what is missing, and give no legal advice. The guide: ${house.guide}`,
      facts: () =>
        cases
          .slice(0, 5)
          .map((c) => `${c.number}, ${c.material.url}, the player is the ${c.playerIs}: ${standing(c)}`)
          .join('\n') || 'There is no notice from or about the player.'
    },
    {
      channel: 'email',
      transcript: thread.map((m) => ({
        from: m.provenance === 'player' ? 'player' : 'actor',
        name: m.from.name,
        text: `${m.subject}\n${freshPart(m.text)}`,
        at: m.at
      }))
    }
  );
  if (!answer.messages.length) return;
  reply(house, email, answer.messages.join('\n\n'));
}

export const startIntake = (): Unsubscribe[] => [
  ...HOUSES.flatMap((house) =>
    house.mail.map((address) =>
      handleMailTo(address, (email) => {
        schedule(
          'takedowns.mail',
          { house: house.id, mailId: email.id },
          { in: (0.5 + 5 * chaos.next()) * HOUR, key: `takedowns.mail:${email.threadId}` }
        );
      })
    )
  ),
  onTask('takedowns.mail', async ({ house: id, mailId }, task) => {
    const house = houseOf(id);
    const email = mail.get().items.find((m) => m.id === mailId);
    if (!house || !email) return;
    try {
      if (!(await readMail(house, email))) await talk(house, email);
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      return waitedFor(task) < 5 * DAY && error.problem !== 'refused' ? { retryIn: 2 * HOUR } : undefined;
    }
  })
];
