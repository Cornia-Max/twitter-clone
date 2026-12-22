import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { getActor, noteAbout } from '@/world/actors';
import { affect } from './books';
import { bidderPowers } from './exit';
import { leaves } from './opening';
import { appeal } from './trust';
import { shiftMood, titleOf, writeToOwner } from './talk';
import { mailFrom } from './tell';
import { accountsIn, activePeople, edit, getFirm, logged, personOf, runs, trust } from './state';
import type { Actor } from '@/contracts/actors';
import type { Power } from '@/world/powers';

/** What people around the boss's companies can really do: staff, users, and whoever wants to buy one. */
export function insidePowers(actor: Actor): Power[] {
  return [...staffPowers(actor), ...userPowers(actor), ...bidderPowers(actor)];
}

function staffPowers(actor: Actor): Power[] {
  const person = personOf(actor.id);
  const firm = person?.status === 'active' ? getFirm(person.firmId) : undefined;
  if (!person || !firm || !runs(firm.id)) return [];
  const colleagues = activePeople(firm).filter(({ id }) => id !== person.id);
  return [
    {
      id: 'write_to_owner',
      when: 'alone',
      what: 'write to the boss in the internal chat: a problem, a question, an idea, a complaint, a warning. text: the message exactly as they would type it',
      weight: 0.1,
      allow: ({ text }) => (text && text.length > 5 ? true : 'say what they write'),
      run: ({ text = '' }, moment) => {
        writeToOwner(firm, person.id, text, moment?.at);
        return `${actor.name} wrote to the boss of ${firm.name}: "${titleOf(text)}"`;
      }
    },
    {
      id: 'quit_job',
      what: `resign from their job at ${firm.name}, for good. Real people do this when they have somewhere to go or cannot take it any more. text: the reason they give`,
      weight: 0.4,
      allow: ({ text }) => (text ? true : 'they would give a reason, or say that they give none'),
      run: ({ text = '' }, moment) => {
        const at = moment?.at ?? clock.now();
        leaves(person.id, text, at);
        affect(firm.id, {
          on: 'mood',
          by: person.managerId ? -0.01 : -0.06,
          rampDays: 2,
          fadeDays: 60,
          why: `${actor.name} resigned`,
          at
        });
        logged(firm.id, actor.name, `Resigned (${person.title})`, false, at);
        mailFrom(
          firm,
          { actorId: actor.id, name: actor.name, box: 'hr' },
          { subject: `Resignation, ${actor.name}`, text, at, path: `/people/${actor.id}` }
        );
        return `${actor.name}, ${person.title} at ${firm.name}, resigned: ${text}`;
      }
    },
    {
      id: 'organise_colleagues',
      when: 'alone',
      what: 'get colleagues behind a demand to the boss: a petition, a works council, a union, a delegation with questions. text: what they demand and in whose name, as they put it to the boss',
      weight: 0.35,
      allow: ({ text }) =>
        !colleagues.length
          ? 'there is nobody to organise'
          : text && text.length > 12
            ? true
            : 'say what they demand',
      run: ({ text = '' }, moment) => {
        const at = moment?.at ?? clock.now();
        writeToOwner(firm, person.id, text, at);
        affect(firm.id, { on: 'mood', by: -0.04, rampDays: 3, fadeDays: 40, why: 'The staff organises', at });
        for (const other of colleagues) shiftMood(other.id, -0.02);
        logged(firm.id, actor.name, `Spoke for the staff: ${titleOf(text)}`, false, at);
        return `${actor.name} and colleagues at ${firm.name} put a demand to the boss: ${text}`;
      }
    },
    {
      id: 'report_problem_inside',
      when: 'alone',
      what: 'open an incident in the company: something broke, leaked, was stolen, went wrong or is about to. Only what fits what is known. text: "low|medium|high: what happened", in one general sentence',
      weight: 0.3,
      allow: ({ text }) =>
        /^\s*(low|medium|high)\s*:\s*\S.{8,}/is.test(text ?? '')
          ? true
          : 'text has to start with low:, medium: or high:',
      run: ({ text = '' }, moment) => {
        const at = moment?.at ?? clock.now();
        const [, level, said = ''] = /^\s*(low|medium|high)\s*:\s*([\s\S]+)$/i.exec(text) ?? [];
        const what = said.charAt(0).toUpperCase() + said.slice(1).trim();
        const severity = (level?.toLowerCase() ?? 'low') as 'low' | 'medium' | 'high';
        if (firm.incidents.some((i) => i.status === 'open' && at - i.at < DAY)) return '';
        edit(
          firm.id,
          (f) =>
            void f.incidents.unshift({
              id: newId('inc'),
              at,
              title: titleOf(what),
              detail:
                titleOf(what) === what.replace(/[.!]$/, '')
                  ? `Reported by ${actor.name}.`
                  : `${what}\n\nReported by ${actor.name}.`,
              severity,
              status: 'open'
            })
        );
        writeToOwner(firm, person.id, what, at);
        return `${actor.name} reported a problem inside ${firm.name}: ${what}`;
      }
    }
  ];
}

function userPowers(actor: Actor): Power[] {
  const account = Object.values(trust.get().accounts).find(({ actorId }) => actorId === actor.id);
  const firm = account && getFirm(account.firmId);
  if (!account || !firm || !runs(firm.id)) return [];
  const second = accountsIn(firm.id).some(({ name, id }) => name === account.name && id !== account.id);
  return account.status === 'banned'
    ? [
        {
          id: 'appeal_ban',
          when: 'alone',
          what: `write to ${firm.name} against the ban of their account. text: what they write, honest or not`,
          weight: 0.15,
          allow: ({ text }) => (text && text.length > 8 ? true : 'say what they write'),
          run: ({ text = '' }, moment) => {
            appeal(account.id, text, moment?.at);
            return `${actor.name} appealed the ban of their ${firm.name} account.`;
          }
        },
        {
          id: 'come_back_under_new_name',
          when: 'alone',
          what: `open a new account at ${firm.name} although they were banned. text: the new user name`,
          weight: 0.2,
          allow: ({ text }) => (second ? 'they did that already' : text ? true : 'needs a user name'),
          run: ({ text = '' }, moment) => {
            const at = moment?.at ?? clock.now();
            const id = newId('user');
            trust.set(
              (s) =>
                void (s.accounts[id] = {
                  ...account,
                  id,
                  handle: text.replace(/[^\w.-]/g, '').slice(0, 24) || `${account.handle}2`,
                  joinedAt: at,
                  status: 'active',
                  statusAt: undefined,
                  reason: undefined,
                  history: [{ at, by: 'System', what: 'Account created. Same device as a banned account.' }],
                  truth: `${account.truth} Came back after a ban.`
                })
            );
            noteAbout(actor.id, `Came back to ${firm.name} under a new name after the ban.`);
            return `${getActor(actor.id)?.name ?? 'A banned user'} opened a new ${firm.name} account after a ban.`;
          }
        }
      ]
    : [];
}
