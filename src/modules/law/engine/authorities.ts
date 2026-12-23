import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { actorCard, getActor, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { deliverEmail, mail } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { isAboutPlayer } from '@/world/deeds';
import { countryName } from '@/world/governments';
import { journal, record } from '@/world/journal';
import { findOrg, orgActor } from '@/world/orgs';
import { playerName } from '@/world/player';
import { homeOf } from './cast';
import { arbitratorIn } from './courts';
import { enter } from './docket';
import { answerBy, notifyPlayer, submit } from './filing';
import { chosen, listed, markUsed } from './grievance';
import { reachable } from './money';
import { playerParty } from './open';
import { allCases, caseOf, law } from './state';
import type { Actor } from '@/contracts/actors';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Grievance, LegalCase } from '@/contracts/law';
import type { Power } from '@/world/powers';

/** Who hears the appeal against the decision of an office. */
const HEARS_APPEALS: Record<string, string> = {
  US: 'United States Court of Appeals',
  GB: 'First-tier Tribunal',
  JM: 'Supreme Court',
  IE: 'Circuit Court',
  CA: 'Federal Court'
};

/* The regulators of the country the player lives in. They work on complaints and on what everybody can read. */

export interface Authority {
  domain: string;
  name: string;
  /** How its files are numbered: 'FTC'. */
  short: string;
  about: string;
}

type Topic = 'consumer' | 'privacy' | 'securities' | 'tax' | 'labour' | 'export';
const TOPICS: Record<Topic, { what: string; words: RegExp }> = {
  consumer: {
    what: 'competition and consumer protection',
    words: /consumer|customer|refund|advert|mislead|price|monopol|competit|scam|fake review|subscription/i
  },
  privacy: {
    what: 'data protection',
    words: /privacy|personal data|data protection|gdpr|scrap|leak|consent|dataset|face|voice/i
  },
  securities: {
    what: 'securities and investors',
    words: /invest|share|securit|token|coin|fund(ing|raise)|insider|stock/i
  },
  tax: { what: 'taxes', words: /\btax|vat|undeclared|payroll/i },
  labour: { what: 'labour', words: /wage|salary|employee|worker|overtime|fired|dismiss|unsafe/i },
  export: { what: 'export control', words: /export|sanction|embargo|\bchip|gpu.*(china|russia|iran)/i }
};

/** Country: domain|name|short|topics, one authority per line. All of them exist. */
const OFFICES: Record<string, string> = {
  US: `ftc.gov|Federal Trade Commission|FTC|consumer,privacy
sec.gov|U.S. Securities and Exchange Commission|SEC|securities
irs.gov|Internal Revenue Service|IRS|tax
dol.gov|U.S. Department of Labor|DOL|labour
bis.gov|Bureau of Industry and Security|BIS|export`,
  GB: `cma.gov.uk|Competition and Markets Authority|CMA|consumer
ico.org.uk|Information Commissioner's Office|ICO|privacy
fca.org.uk|Financial Conduct Authority|FCA|securities
hmrc.gov.uk|HM Revenue & Customs|HMRC|tax
acas.org.uk|Advisory, Conciliation and Arbitration Service|ACAS|labour
ecju.trade.gov.uk|Export Control Joint Unit|ECJU|export`,
  JM: `consumeraffairsjamaica.gov.jm|Consumer Affairs Commission|CAC|consumer
oic.gov.jm|Office of the Information Commissioner|OIC|privacy
fscjamaica.org|Financial Services Commission|FSC|securities
jamaicatax.gov.jm|Tax Administration Jamaica|TAJ|tax
mlss.gov.jm|Ministry of Labour and Social Security|MLSS|labour
tradeboard.gov.jm|Trade Board Limited|TBL|export`,
  DE: `bundeskartellamt.de|Bundeskartellamt|BKartA|consumer
bfdi.bund.de|Bundesbeauftragte für den Datenschutz|BfDI|privacy
bafin.de|BaFin|BaFin|securities
bzst.de|Bundeszentralamt für Steuern|BZSt|tax
bafa.de|Bundesamt für Wirtschaft und Ausfuhrkontrolle|BAFA|export`,
  FR: `economie.gouv.fr|DGCCRF|DGCCRF|consumer
cnil.fr|CNIL|CNIL|privacy
amf-france.org|Autorité des marchés financiers|AMF|securities
impots.gouv.fr|Direction générale des Finances publiques|DGFiP|tax`,
  IE: `ccpc.ie|Competition and Consumer Protection Commission|CCPC|consumer
dataprotection.ie|Data Protection Commission|DPC|privacy
centralbank.ie|Central Bank of Ireland|CBI|securities
revenue.ie|Office of the Revenue Commissioners|REV|tax
workplacerelations.ie|Workplace Relations Commission|WRC|labour`,
  NL: `acm.nl|Autoriteit Consument & Markt|ACM|consumer
autoriteitpersoonsgegevens.nl|Autoriteit Persoonsgegevens|AP|privacy
afm.nl|Autoriteit Financiële Markten|AFM|securities
belastingdienst.nl|Belastingdienst|BD|tax
nlarbeidsinspectie.nl|Nederlandse Arbeidsinspectie|NLA|labour`,
  CA: `competition-bureau.canada.ca|Competition Bureau Canada|CB|consumer
priv.gc.ca|Office of the Privacy Commissioner of Canada|OPC|privacy
osc.ca|Ontario Securities Commission|OSC|securities
canada.ca|Canada Revenue Agency|CRA|tax`,
  AU: `accc.gov.au|Australian Competition and Consumer Commission|ACCC|consumer
oaic.gov.au|Office of the Australian Information Commissioner|OAIC|privacy
asic.gov.au|Australian Securities and Investments Commission|ASIC|securities
ato.gov.au|Australian Taxation Office|ATO|tax
fairwork.gov.au|Fair Work Ombudsman|FWO|labour`,
  IN: `cci.gov.in|Competition Commission of India|CCI|consumer
sebi.gov.in|Securities and Exchange Board of India|SEBI|securities
incometax.gov.in|Income Tax Department|ITD|tax`,
  NG: `fccpc.gov.ng|Federal Competition and Consumer Protection Commission|FCCPC|consumer
ndpc.gov.ng|Nigeria Data Protection Commission|NDPC|privacy
sec.gov.ng|Securities and Exchange Commission Nigeria|SEC|securities
firs.gov.ng|Federal Inland Revenue Service|FIRS|tax`,
  KE: `cak.go.ke|Competition Authority of Kenya|CAK|consumer
odpc.go.ke|Office of the Data Protection Commissioner|ODPC|privacy
cma.or.ke|Capital Markets Authority|CMA|securities
kra.go.ke|Kenya Revenue Authority|KRA|tax`,
  TT: `ftc.gov.tt|Trinidad and Tobago Fair Trading Commission|FTC|consumer
ttsec.org.tt|Trinidad and Tobago Securities and Exchange Commission|TTSEC|securities
ird.gov.tt|Inland Revenue Division|IRD|tax`
};

export const authoritiesHere = (country = homeOf().countryCode): (Authority & { topics: Topic[] })[] =>
  (OFFICES[country] ?? '')
    .split('\n')
    .filter(Boolean)
    .map((row) => {
      const [domain, name, short, topics] = row.split('|');
      const list = topics.split(',') as Topic[];
      return { domain, name, short, topics: list, about: list.map((t) => TOPICS[t].what).join(', ') };
    });

export function authorityActor({ domain, name, about }: Authority, country?: string): Actor {
  const org = findOrg(domain);
  if (org) return orgActor(org);
  return (
    getActor(`org:${domain}`) ??
    rememberActor({
      id: `org:${domain}`,
      kind: 'org',
      name,
      real: true,
      simulatable: true,
      handles: { email: domain },
      website: `https://${domain}`,
      headline: `Public authority for ${about}`,
      location: country ? countryName(country) : homeOf().country,
      interests: [],
      voice: 'official, exact, unhurried, quotes the rule it applies, no opinion about anything else',
      traits: {
        warmth: 0.3,
        skepticism: 0.8,
        humor: 0.02,
        generosity: 0.1,
        techSavvy: 0.4,
        temper: 0.2,
        activity: 0.5
      },
      reach: 60_000,
      relation: { sentiment: 0, familiarity: 0, notes: [] }
    })
  );
}

const officeOf = (actor: Actor): (Authority & { topics: Topic[] }) | undefined =>
  authoritiesHere().find(
    ({ domain, name }) =>
      actor.id === `org:${domain}` || actor.handles.email === domain || actor.name === name
  ) ??
  // One of another country that has the player's business on its desk.
  Object.keys(OFFICES)
    .flatMap(authoritiesHere)
    .find(({ domain }) => actor.id === `org:${domain}`);
/** Taxes, licences and registrations are applied for and paid; there an office keeps an account of its own. */
export function hearsComplaints(actorId: Id): boolean {
  const actor = getActor(actorId);
  const topics = (actor && officeOf(actor)?.topics) ?? [];
  return topics.some((t) => ['privacy', 'consumer', 'labour'].includes(t));
}
export const isAuthorityActor = (actor: Actor): boolean => !!officeOf(actor);

/** The one that is asked for, or the one whose job it is. */
export function authorityFor(about: string, wanted = '', country?: string): Authority | undefined {
  const all = authoritiesHere(country);
  const name = wanted.toLowerCase().trim();
  const named =
    name.length > 1
      ? all.find(
          (a) =>
            a.short.toLowerCase() === name ||
            a.domain === name ||
            a.name.toLowerCase().includes(name) ||
            name.includes(a.name.toLowerCase())
        )
      : undefined;
  return named ?? all.find(({ topics }) => topics.some((t) => TOPICS[t].words.test(about))) ?? all[0];
}

/* ------------------------------------------------------ complaints ------------------------------------------------ */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody at the authority opens the letter. */
    'law.inbox': { complaintId: Id };
  }
}

export function complain(input: {
  byId?: Id;
  about: string;
  authority?: string;
  country?: string;
  at?: Ms;
}): void {
  const office = authorityFor(input.about, input.authority, input.country);
  if (!office || !input.about.trim()) return;
  const at = input.at ?? clock.now();
  const id = newId('cpl');
  const authorityId = authorityActor(office, input.country).id;
  law.set(
    (s) =>
      void s.complaints.push({
        id,
        at,
        authorityId,
        byId: input.byId,
        about: input.about.trim().slice(0, 900)
      })
  );
  // Public offices are not quick.
  schedule('law.inbox', { complaintId: id }, { at: at + rng(id).float(2, 9) * DAY });
}

const DESK = `You are the intake office of a public authority. A complaint or a public fact lies on the desk. Decide as such an office really does: most complaints are filed away, because they are not its business, too thin, or too small. One clear and serious matter, or several complaints about the same thing, lead to questions to the company concerned.
- does: "nothing" (filed away) | "reply" (tell whoever wrote that nothing will be done, or who is in charge; only when a person expects an answer) | "ask" (open a file and send questions to the party concerned)
- subject: what the file is about, as a legal ground in a few words
- text: for "ask" the letter with three to six numbered, specific questions and what documents to send, the rule it rests on in general words, and the day by which the answers have to be there; for "reply" two or three dry sentences. Plain Markdown, no heading, no signature.`;

async function readComplaint(id: Id, at: Ms): Promise<void> {
  const complaint = law.get().complaints.find((c) => c.id === id);
  const authority = complaint && getActor(complaint.authorityId);
  if (!complaint || !authority || complaint.readAt) return;
  const same = law
    .get()
    .complaints.filter((c) => c.authorityId === authority.id && c.id !== id && at - c.at < 180 * DAY);
  const byPlayer = !complaint.byId;
  const open = allCases().find((c) => c.plaintiff.actorId === authority.id && c.stage !== 'closed');
  const answer = await brain.json({
    task: 'law.inbox',
    lane: 'ambient',
    system: DESK,
    prompt: [
      worldBrief({ news: 3 }),
      `<you>\n${actorCard(authority)}\n</you>`,
      `Answers to a letter of today are due on ${answerBy()}.`,
      `<complaint from="${byPlayer ? 'the player' : (getActor(complaint.byId ?? '')?.name ?? 'a member of the public')}">\n${complaint.about}\n</complaint>`,
      same.length > 0 &&
        `Earlier complaints:\n${same
          .slice(-6)
          .map((c) => `- ${c.about.slice(0, 200)}`)
          .join('\n')}`,
      open &&
        `A file about the player is already open: ${open.cause}. It takes this in; do not open another.`,
      byPlayer &&
        'The complaint is about somebody else. "ask" then means that this other party gets the questions.'
    ]
      .filter(Boolean)
      .join('\n'),
    maxTokens: 900,
    schema: z.object({ does: z.enum(['nothing', 'reply', 'ask']), subject: z.string(), text: z.string() })
  });
  law.set((s) => {
    const target = s.complaints.find((c) => c.id === id);
    if (target) target.readAt = at;
  });
  if (answer.does === 'ask' && !byPlayer) {
    if (open)
      enter(open.id, {
        at,
        by: 'court',
        kind: 'notice',
        title: 'Further complaint received',
        text: complaint.about,
        unfiled: true
      });
    else
      openInquiry(authority, { cause: answer.subject, facts: complaint.about, questions: answer.text, at });
  } else if (byPlayer && answer.does !== 'nothing' && answer.text.trim()) {
    const office = officeOf(authority);
    deliverEmail({
      from: {
        name: authority.name,
        email: `complaints@${office?.domain ?? authority.handles.email ?? 'gov'}`
      },
      actorId: authority.id,
      subject: `Your complaint: ${answer.subject}`,
      text:
        answer.does === 'reply'
          ? answer.text.trim()
          : `We have opened a file on the matter you reported and sent questions to the party concerned. We do not report on the progress of our work.`,
      category: 'primary',
      provenance: 'simulated',
      at
    });
    if (answer.does === 'ask')
      record({
        text: `The ${authority.name} opened a file after a complaint by the player: ${answer.subject}.`,
        who: [authority.id],
        weight: 0.4,
        at
      });
  }
}

/** What a decision may cost at most: in proportion to what the party has, as the law sets it by size. */
export function capFor(companyId?: Id): Cents {
  const assets = reachable({ companyId }).reduce((sum, { balanceCents }) => sum + balanceCents, 0);
  return Math.round(Math.min(2_000_000_000, Math.max(1_000_000, assets * 0.25)));
}

export function openInquiry(
  authority: Actor,
  input: { cause: string; facts: string; questions: string; at: Ms }
): LegalCase {
  const { cause, facts, questions, at } = input;
  const company = currentCompany();
  const id = newId('case');
  const office = officeOf(authority);
  const home = homeOf();
  const courtId = `authority.${authority.id}`;
  const defendant = playerParty(company?.id);
  const docket = `${office?.short ?? 'File'}-${new Date(at).getFullYear()}-${String(rng(id).int(100, 9800)).padStart(4, '0')}`;
  const cap = capFor(company?.id);
  const file: LegalCase = {
    id,
    docket,
    court: authority.name,
    courtId,
    track: 'authority',
    kind: 'regulatory',
    title: `${authority.name}: ${cause}`,
    plaintiff: { actorId: authority.id, name: authority.name },
    defendant,
    playerIs: 'defendant',
    companyId: company?.id,
    cause,
    facts: facts.slice(0, 2500),
    demandCents: cap,
    stage: 'discovery',
    openedAt: at,
    servedAt: at,
    deadlines: [],
    offers: [],
    orders: [],
    entries: []
  };
  law.set((s) => {
    s.cases[id] = file;
    s.courts[courtId] = {
      ...arbitratorIn(home.countryCode, home.city, cap),
      id: courtId,
      name: authority.name,
      division: '',
      short: office?.short ?? authority.name,
      registry: `enforcement@${office?.domain ?? authority.handles.email ?? 'gov'}`,
      answerDays: 21,
      payDays: 30,
      appealDays: 30,
      appeal: HEARS_APPEALS[home.countryCode] ?? 'Administrative Court',
      feeCents: 0
    };
  });
  bus.emit('case.changed', { case: file, event: 'opened' });
  const sent = submit(id, 'plaintiff', {
    type: 'request',
    title: `Request for information: ${cause}`,
    text: questions,
    at
  });
  const now = caseOf(id) ?? file;
  if (!sent.ok)
    notifyPlayer(
      now,
      enter(id, { at, by: 'plaintiff', kind: 'letter', title: cause, text: questions, unfiled: true }),
      at
    );
  return now;
}

/* -------------------------------------------------------- powers -------------------------------------------------- */

const PUBLIC_MATTER =
  /\b(customer|consumer|user|personal data|privacy|leak|scrap|investor|shares?|token|fraud|scam|fake|mislead|unpaid|wage|fired|export|tax|breach|copyright|deepfake|voice|safety|weapon)\b/i;

/** Public facts about the player an authority could look into by itself. */
function publicFacts(): Grievance[] {
  const since = clock.now() - 60 * DAY;
  return journal
    .get()
    .entries.filter(
      (e) =>
        e.at > since &&
        e.public &&
        e.weight >= 0.35 &&
        !/^(case|law|visit):/.test(e.key ?? '') &&
        !(e.id in law.get().used) &&
        isAboutPlayer(e.text) &&
        PUBLIC_MATTER.test(e.text)
    )
    .slice(-4)
    .map(({ id, text, at }) => ({ id, text, at }));
}

/** What the player told the office about themselves: who reports their own mistake has a file too. */
const ownWords = (domain: string): Grievance[] =>
  mail
    .get()
    .items.filter(
      ({ id, provenance, at, to }) =>
        provenance === 'player' &&
        clock.now() - at < 60 * DAY &&
        !(id in law.get().used) &&
        to.some(({ email }) => email.toLowerCase().endsWith(`@${domain}`))
    )
    .slice(0, 2)
    .map(({ id, at, text }) => ({
      id,
      at,
      text: `${playerName()} wrote to this office: ${text.split(/\nOn .{8,120} wrote:/)[0].slice(0, 700)}`
    }));

export function authorityPowers(actor: Actor): Power[] {
  const office = officeOf(actor);
  if (!office || allCases().some((c) => c.plaintiff.actorId === actor.id && c.stage !== 'closed')) return [];
  const letters = law
    .get()
    .complaints.filter(
      (c) =>
        c.authorityId === actor.id && c.byId && !(c.id in law.get().used) && clock.now() - c.at < 200 * DAY
    )
    .map(({ id, about, at }): Grievance => ({ id, text: about, at }));
  const list = [...letters, ...publicFacts(), ...ownWords(office.domain)].slice(-5);
  if (!list.length) return [];
  return [
    {
      id: 'open_inquiry',
      what: `Opens a formal file about the player and sends questions with a deadline; only for what falls under ${office.about}. It is how this office gets answers: questions in an ordinary letter bind nobody. Known to you and without a file so far (the numbers are only for this list, nobody outside has seen them): ${listed(list)}. text: "#number | subject of the inquiry | the letter". The letter says what the office knows and which rule it falls under, asks its numbered questions and names ${answerBy()} as the day by which the answers have to be there.`,
      weight: 0.6,
      allow: (args) =>
        !chosen(list, args)
          ? 'start with a number from the list'
          : (args.text ?? '').split('|').length < 3
            ? 'the questions are missing'
            : true,
      run: (args, moment) => {
        const g = chosen(list, args);
        const [, cause = 'compliance', ...questions] = (args.text ?? '').split('|');
        if (!g) return '';
        const file = openInquiry(actor, {
          cause: cause.trim().slice(0, 90),
          facts: g.text,
          questions: questions.join('|').trim(),
          at: moment?.at ?? clock.now()
        });
        markUsed(g.id, file.id);
        return `The ${actor.name} opened an inquiry into ${file.defendant.name}: ${file.cause}.`;
      }
    }
  ];
}

export function startAuthorities(): Unsubscribe[] {
  return [
    onTask('law.inbox', async ({ complaintId }, task) => {
      try {
        await readComplaint(complaintId, task.at);
      } catch (error) {
        // A letter can lie on a desk for a long time.
        if (error instanceof BrainError && error.problem !== 'refused' && waitedFor(task) < 60 * DAY)
          return { retryIn: 9 * HOUR };
        throw error;
      }
    })
  ];
}
