import { hash } from '@/kernel/rng';
import { brandOfHost } from '@/ui/brands';
import { findOrg } from '@/world/orgs';
import type { EmailAddress } from '@/contracts/comms';

/** What Gmail accepts in the To field. */
const ADDRESS = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}$/i;
export const isAddress = (text: string): boolean =>
  ADDRESS.test(text) && !/\.\.|^\.|\.@|@-|-\./.test(text) && text.length <= 254;

export const domainOf = (address: string): string => address.toLowerCase().split('@').pop() ?? '';
export const localOf = (address: string): string => address.toLowerCase().split('@')[0];
/** Gmail ignores dots and everything after a plus sign. */
export const mailboxKey = (address: string): string => {
  const domain = domainOf(address);
  const local = localOf(address).split('+')[0];
  return /^(gmail|googlemail)\.com$/.test(domain)
    ? `${local.replace(/\./g, '')}@gmail.com`
    : `${local}@${domain}`;
};
export const sameMailbox = (a: string, b: string): boolean => mailboxKey(a) === mailboxKey(b);

/** 'Ann Lee <ann@example.com>, bob@example.com' → addresses; anything unreadable comes back in `invalid`. */
export function parseAddresses(text: string): { valid: EmailAddress[]; invalid: string[] } {
  const valid: EmailAddress[] = [];
  const invalid: string[] = [];
  for (const raw of text.match(/(?:"[^"]*"|[^,;\n])+/g) ?? []) {
    const part = raw.trim();
    if (!part) continue;
    const angled = /^(.*?)<\s*([^<>\s]+)\s*>$/.exec(part);
    const email = (angled ? angled[2] : part.replace(/^mailto:/i, '')).trim();
    const name = angled ? angled[1].trim().replace(/^"|"$/g, '').trim() : '';
    if (isAddress(email)) valid.push({ name, email });
    else invalid.push(part);
  }
  return { valid, invalid };
}

export const showAddress = ({ name, email }: EmailAddress): string => (name ? `${name} <${email}>` : email);
export const nameOf = ({ name, email }: EmailAddress): string => name || email.split('@')[0];

/** Public mail services: whoever is behind such an address is a private person. */
const FREEMAIL = new Set(
  'gmail.com googlemail.com outlook.com hotmail.com live.com msn.com yahoo.com ymail.com icloud.com me.com mac.com aol.com proton.me protonmail.com pm.me gmx.de gmx.net gmx.com web.de mail.com zoho.com fastmail.com hey.com yandex.com mail.ru qq.com 163.com naver.com hotmail.co.uk yahoo.co.uk hotmail.fr orange.fr free.fr libero.it t-online.de comcast.net verizon.net att.net'.split(
    ' '
  )
);
export const isFreemail = (domain: string): boolean => FREEMAIL.has(domain.toLowerCase());

/**
 * The company an address certainly belongs to, by its domain: stripe.com for receipts@mail.stripe.com. Nothing for a
 * lookalike such as stripe-billing.com and nothing for a private mailbox.
 */
export function companyAt(address: string): string | undefined {
  const host = domainOf(address);
  if (isFreemail(host)) return undefined;
  return findOrg(host)?.domain ?? (brandOfHost(host) && registrable(host));
}

export const isUnattended = (address: string): boolean =>
  /^(no-?reply|do-?not-?reply|noreply\w*|mailer-daemon|postmaster|bounces?|notifications?|alerts?)([.+-]|$)|[.+-]no-?reply$/.test(
    localOf(address)
  );

export interface Department {
  id: string;
  /** For the model: what this mailbox is and how it works. */
  is: string;
  /** Such mailboxes confirm receipt with a ticket number. */
  tickets?: boolean;
}

const DEPARTMENTS: [RegExp, Department][] = [
  [
    /^(support|help|helpdesk|service|customer[._-]?(service|care|support)|care|billing|refunds?|orders?)$/,
    {
      id: 'support',
      is: 'the customer support queue: tier-one agents working through tickets with macros, first real answer after one to three days',
      tickets: true
    }
  ],
  [
    /^(press|media|pr|newsroom|communications|comms)$/,
    {
      id: 'press',
      is: 'the press office: answers journalists, sends everybody else away in one line'
    }
  ],
  [
    /^(tips?|editors?|editorial|news|newsdesk|letters|pitches|stories)$/,
    {
      id: 'editorial',
      is: 'an editorial inbox that receives hundreds of pitches a day; an editor answers only when there is a real, checkable story, and then asks for evidence'
    }
  ],
  [
    /^(jobs?|careers?|recruiting|recruitment|talent|hiring|hr|people)$/,
    {
      id: 'jobs',
      is: 'recruiting: applications go through the careers page, and most mails get no more than a pointer to it',
      tickets: true
    }
  ],
  [
    /^(sales|business|enterprise|quotes?|wholesale)$/,
    {
      id: 'sales',
      is: 'sales: every lead gets an answer. Quick and personal with budget and volume; otherwise a few lines that sort people out: who pays, how much, for what, by when. Whoever dodges that twice hears nothing more'
    }
  ],
  [
    /^(partners?|partnerships?|bd|bizdev|collab(orations?)?)$/,
    {
      id: 'partners',
      is: 'partnerships: one or two people who mostly get requests for exposure and turn them down in a line or two. Something their own product could use, like users, data, a language, a channel, a result they can check, gets questions back or is passed on to the team it concerns; so is a wish to buy in bulk, which sales takes over'
    }
  ],
  [
    /^(invest(ors?|ments?)?|ir|investor[._-]?relations|deals|pitch|plans|founders|capital)$/,
    {
      id: 'investment',
      is: 'the inbox for pitches or investor matters: an associate skims it weekly; nearly all pitches get a pass in two lines, the hopeless ones nothing; interest means precise questions about traction, team and terms, not money'
    }
  ],
  [
    /^(legal|dmca|copyright|compliance|privacy|dpo|gdpr|trademarks?)$/,
    {
      id: 'legal',
      is: 'the legal department: slow, formal, answers only what it must',
      tickets: true
    }
  ],
  [
    /^(security|abuse|bugbounty|psirt|cert)$/,
    {
      id: 'security',
      is: 'the security team: takes concrete, reproducible reports seriously, ignores the rest',
      tickets: true
    }
  ],
  [
    /^(admissions?|registrar|international|gradadmissions|apply|admit|studentservices)$/,
    {
      id: 'admissions',
      is: 'an admissions or student office at a university: answers within a few working days, points to requirements and deadlines'
    }
  ],
  [
    /^(leasing|rentals?|lettings?|realestate|property|landlord|viewings?)$/,
    {
      id: 'leasing',
      is: 'the leasing office: answers people who want to rent, asks for budget, dates, references and proof of income or company accounts'
    }
  ],
  [
    /^(info|contact|hello|hi|hey|mail|office|team|general|enquir(y|ies)|inquir(y|ies)|ask|feedback|reception|admin)$/,
    {
      id: 'front',
      is: 'the general inbox: somebody forwards what matters to those it concerns, who then answer, and leaves advertising and chatter unanswered'
    }
  ]
];

/** Which office a mailbox name belongs to, or undefined when it looks like a person's own address. */
export const departmentOf = (address: string): Department | undefined => {
  const local = localOf(address).split('+')[0];
  return DEPARTMENTS.find(([pattern]) => pattern.test(local))?.[1];
};

const COMMON_WORDS =
  /the|and|cat|dog|love|music|game|gamer|player|cool|real|official|mail|photo|art|studio|dev|code|tech|star|blue|red|green|black|white|king|queen|girl|boy|man|sun|moon|sky|fox|wolf|bear|book|coffee|run|rock|night|day|home|work|shop|life|world|baby|happy|lucky|super|mega|crypto|trade|dr|mr|mrs|miss/;
const VOWELS = /[aeiouy]/g;

/** Keyboard mashing: nobody ever registered it, so a server answers "550 5.1.1 no such user". */
export function looksRandom(local: string): boolean {
  const name = local.toLowerCase().split('+')[0];
  const letters = name.replace(/[^a-z]/g, '');
  if (name.length < 6) return false;
  if (!letters) return true;
  if (/(.)\1{3}/.test(name) || /(asdf|sdfg|dfgh|qwer|wert|zxcv|hjkl|jkl;|uiop)/.test(name)) return true;
  if (letters.length < 6) return false;
  const vowels = (letters.match(VOWELS) ?? []).length / letters.length;
  const longestRun = Math.max(...letters.split(/[aeiouy]+/).map((part) => part.length));
  return (vowels < 0.16 || longestRun >= 6) && !COMMON_WORDS.test(letters);
}

/** Whether a private mailbox was ever registered. Always the same answer for the same address. */
export const privateMailboxExists = (address: string): boolean => {
  const local = localOf(address).split('+')[0];
  if (looksRandom(local)) return false;
  if (/^(gmail|googlemail)\.com$/.test(domainOf(address)) && local.replace(/\./g, '').length < 6)
    return false;
  return hash(`mailbox:${mailboxKey(address)}`) % 100 >= 8;
};

const title = (word: string): string => word[0].toUpperCase() + word.slice(1);
/** 'maria.lopez88' → 'Maria Lopez'; undefined when no name can be read from it. */
export function nameFromLocal(local: string): string | undefined {
  const parts = local
    .split('+')[0]
    .replace(/\d+$/, '')
    .split(/[._-]+/)
    .filter((part) => /^[a-z]{2,}$/i.test(part));
  return parts.length >= 2 && parts.length <= 3 ? parts.map(title).join(' ') : undefined;
}

/** Registrable part of a host: 'mail.bbc.co.uk' → 'bbc.co.uk'. Good enough for mail. */
export function registrable(host: string): string {
  const parts = host.toLowerCase().split('.');
  const wide =
    parts.length > 2 &&
    /^(co|com|org|net|gov|ac|edu|gob|or|ne)$/.test(parts.at(-2) ?? '') &&
    (parts.at(-1)?.length ?? 0) === 2;
  return parts.slice(wide ? -3 : -2).join('.');
}
