import { clock, DAY, HOUR } from '@/kernel/clock';
import { chaos, hash } from '@/kernel/rng';
import { cancelTask, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { currentAccount, liftRestriction, restrictAccount } from '@/world/accounts';
import { accountsState } from '@/world/accounts-state';
import { getActor, noteAbout } from '@/world/actors';
import { deliverEmail, playerEmail } from '@/world/comms';
import { controls } from '@/world/holdings';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { ORGS, orgActor } from '@/world/orgs';
import { playerName } from '@/world/player';
import { addBusinessDays } from './days';
import { findPublished, platformOf } from '@/world/published';
import type { Located } from '@/world/published';
import { caseNumber, HOST_ONLY, houseOf, lumenUrl, noticePath, NOTICES, type House } from './houses';
import { examine } from './evidence';
import { judge } from './judge';
import { versionOf, volumeOf } from './things';
import { counterText, noticeText } from './papers';
import { freePath } from './record';
import { missingInCounter, missingInNotice } from './statute';
import { addCase, allCases, caseById, isDown, isOver, move, strikesAgainst, takedowns } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { LegalCase } from '@/contracts/law';
import type { ClaimKind, CounterForm, NoticeForm, TakedownCase, TakedownParty } from '@/contracts/takedowns';
import type { Verdict } from './judge';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody at the platform gets to the notice. */
    'takedowns.read': { id: Id; instruction?: string };
    /** The day or so the owner had to make changes is over. */
    'takedowns.due': { id: Id };
    /** The waiting time after a counter-notice is over. */
    'takedowns.back': { id: Id };
    /** The uploader or the claimant, when it is not the player, thinks about what came in the mail. */
    'takedowns.think': { id: Id; as: 'uploader' | 'claimant' };
    'takedowns.lapse': { id: Id };
  }
}

const LAW = 'https://www.law.cornell.edu/uscode/text/17/512';
const long = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'full' });

export const partyOf = (actorId: Id | undefined): TakedownParty => {
  if (!actorId) return { name: playerName(), email: playerEmail()?.email };
  const actor = getActor(actorId);
  return { actorId, name: actor?.name ?? 'Unknown', email: actor?.handles.email };
};

/* ------------------------------------------------------- mail ----------------------------------------------------- */

/** Mail from the platform to the player, in the conversation this case has. */
export function write(item: TakedownCase, subject: string, text: string, at: Ms = clock.now()): void {
  const house = houseOf(item.platform);
  const email = deliverEmail({
    from: { name: house?.sender ?? 'Legal', email: house?.mail[0] ?? 'legal@example.com' },
    subject: `${subject} [${item.number}]`,
    text,
    brand: house?.service,
    category: 'primary',
    important: true,
    provenance: 'simulated',
    threadId: item.threadId,
    at
  });
  if (email && !item.threadId) move(item.id, { threadId: email.threadId });
}

const links = (house: House | undefined): string =>
  [
    house && `Our policy: ${house.guide}`,
    house?.counterForm && `Counter-notice form: ${house.counterForm}`,
    `The law: ${LAW}`
  ]
    .filter(Boolean)
    .join('\n');

/* ----------------------------------------------------- notices ---------------------------------------------------- */

interface Submission {
  platform: string;
  kind?: ClaimKind;
  form: NoticeForm;
  byId?: Id;
  evidenceId?: Id;
  hostId?: Id;
  threadId?: Id;
  /** Material a company of the player hosts and that has no address of its own here. */
  external?: { url: string; title: string; shows: string; uploader: string };
  at?: Ms;
}

/** A company the player controls decides about what its users put there. */
const hostedByPlayer = (house: House | undefined): Id | undefined => {
  const org = house && ORGS.find(({ domain }) => domain === house.domain);
  if (!org) return undefined;
  const { id } = orgActor(org);
  return controls(id) ? id : undefined;
};

export type Submitted = { ok: true; case: TakedownCase } | { ok: false; missing: string[] };

const roleOf = (
  byId: Id | undefined,
  item: Located | null,
  hostId: Id | undefined
): TakedownCase['playerIs'] =>
  !byId ? 'claimant' : item && !item.byId ? 'uploader' : hostId ? 'host' : undefined;

export function submit(input: Submission): Submitted {
  const { platform, kind = 'copyright', form, byId, at = clock.now(), external } = input;
  const missing = missingInNotice(form, kind);
  if (missing.length) return { ok: false, missing };
  const house = houseOf(platform);
  const item = findPublished(form.urls[0]);
  const hostId = input.hostId ?? hostedByPlayer(house);
  const claimant: TakedownParty = {
    ...(byId && { actorId: byId }),
    name: form.name,
    email: form.email,
    ...(form.behalfOf && { behalfOf: form.behalfOf })
  };
  const playerIs = roleOf(byId, item, hostId);
  const created = addCase(
    {
      number: caseNumber(house, `${platform}:${form.urls[0]}:${at}`),
      kind,
      platform,
      material: item
        ? { ref: item.ref, url: item.url, title: item.title, kind: item.kind, shows: item.shows }
        : {
            ref: '',
            url: external?.url ?? form.urls[0],
            title: external?.title ?? form.urls[0],
            kind: 'upload',
            shows: external?.shows ?? ''
          },
      claimant,
      uploader: item ? partyOf(item.byId) : { name: external?.uploader ?? 'Unknown' },
      ...(playerIs && { playerIs }),
      ...(hostId && { hostId }),
      stage: 'received',
      openedAt: at,
      notice: form,
      evidenceId: input.evidenceId,
      threadId: input.threadId
    },
    { at, by: 'claimant', title: 'Notice received', text: noticeText({ notice: form, kind }) }
  );
  if (item)
    void versionOf(item).then((version) => {
      const now = caseById(created.id);
      if (now) move(created.id, { material: { ...now.material, version } });
    });
  if (playerIs === 'claimant')
    write(
      created,
      'We received your notice',
      [
        `Thank you for your ${kind} notice about ${created.material.url}.`,
        `Your reference number is ${created.number}. Someone on our team will read it. If we need more from you, we will ask in this conversation.`,
        house?.publishes
          ? 'We publish the notices we act on, with personal information removed, at https://github.com/github/dmca.'
          : 'A copy of your notice, with your contact information, is passed on to the person who uploaded the content.'
      ].join('\n\n'),
      at
    );
  if (playerIs === 'host') askOwner(created, at);
  schedule(
    'takedowns.read',
    { id: created.id },
    {
      at: playerIs === 'host' ? addBusinessDays(at, 2) : at + (3 + (hash(created.id) % 30)) * HOUR,
      key: `takedowns.read:${created.id}`
    }
  );
  return { ok: true, case: created };
}

function askOwner(item: TakedownCase, at: Ms): void {
  write(
    item,
    `${item.kind === 'trademark' ? 'Trademark complaint' : 'DMCA notice'}: ${item.material.title.slice(0, 60)}`,
    [
      `A notice came in about something a user put on ${houseOf(item.platform)?.name ?? 'our platform'}. It is complete in form.`,
      noticeText(item),
      `What it is about, uploaded by ${item.uploader.name}: ${item.material.shows || item.material.title}`,
      `Reply and say what should happen: take it down, refuse it, or ask the claimant something. Without an answer the team decides by itself on ${long(addBusinessDays(at, 2))}. A company that ignores valid notices loses the protection of the law against claims over what its users upload: ${LAW}`
    ].join('\n\n'),
    at
  );
}

/** The platform read it. */
async function apply(id: Id, verdict: Verdict, at: Ms): Promise<void> {
  const item = caseById(id);
  if (!item || item.stage !== 'received') return;
  const house = houseOf(item.platform);
  const toClaimant = (subject: string, text: string): void => {
    if (item.playerIs === 'claimant') write(item, subject, text, at);
    if (item.playerIs === 'host') write(item, `Decided: ${subject.toLowerCase()}`, verdict.reason, at);
  };
  switch (verdict.decision) {
    case 'refuse': {
      move(
        id,
        { stage: 'refused', ...(verdict.knowinglyFalse && { baseless: true }) },
        { at, by: 'platform', title: 'No action taken', text: verdict.reason }
      );
      toClaimant('We did not act on your notice', verdict.message);
      if (item.claimant.actorId && item.playerIs === 'uploader')
        write(
          item,
          'A notice about your content was refused',
          `${item.claimant.name} asked us to remove ${item.material.url}. We looked at the notice and did not act on it: ${verdict.reason}\n\nYou do not have to do anything.`,
          at
        );
      if (verdict.knowinglyFalse) aftermath(id, at);
      return;
    }
    case 'ask':
      move(
        id,
        { stage: 'returned', missing: [verdict.message], dueAt: addBusinessDays(at, 10) },
        { at, by: 'platform', title: 'Question to the claimant', text: verdict.message }
      );
      toClaimant('We need more information', `${verdict.message}\n\nPlease reply to this message.`);
      schedule('takedowns.lapse', { id }, { at: addBusinessDays(at, 10), key: `takedowns.lapse:${id}` });
      if (item.claimant.actorId) schedule('takedowns.think', { id, as: 'claimant' }, { at: at + DAY });
      return;
    case 'forward':
      forward(item, at);
      return;
    case 'warn_owner': {
      const dueAt = addBusinessDays(at, 1);
      move(
        id,
        { stage: 'notified', dueAt },
        { at, by: 'platform', title: 'Owner notified', text: verdict.reason }
      );
      toClaimant(
        'We contacted the owner',
        `${verdict.message}\n\nWe have asked the owner to make changes. If nothing changes by ${long(dueAt)}, the content is disabled.`
      );
      if (item.playerIs === 'uploader')
        write(
          item,
          `[Action required] ${house?.name} DMCA notice about ${item.material.title.slice(0, 60)}`,
          [
            `We received a DMCA notice about ${item.material.url} from ${item.claimant.name}${item.claimant.behalfOf ? `, for ${item.claimant.behalfOf}` : ''}. It concerns parts of it.`,
            noticeText(item),
            `If you want to make changes, please do so before ${long(dueAt)} and tell us by replying to this message. If you do nothing, we will have to disable access to the content.`,
            `If you believe that the notice is a mistake, you can send a counter-notice after the content was disabled.\n${links(house)}`
          ].join('\n\n'),
          at
        );
      if (item.uploader.actorId) schedule('takedowns.think', { id, as: 'uploader' }, { at: at + 8 * HOUR });
      schedule('takedowns.due', { id }, { at: dueAt, key: `takedowns.due:${id}` });
      return;
    }
    case 'remove':
      await remove(id, at, verdict);
  }
}

/** Cloudflare stands in front of a site and hosts nothing: it says who does. */
function forward(item: TakedownCase, at: Ms): void {
  const host = findPublished(item.material.url);
  const behind = host && houseOf(host.platform);
  const pass = item.platform === 'cloudflare';
  const quiet = item.notice?.remedy === HOST_ONLY;
  const to = quiet ? 'the hosting provider' : 'the owner of the website and its hosting provider';
  move(
    item.id,
    { stage: 'closed' },
    {
      at,
      by: 'platform',
      title: 'Forwarded',
      text: pass
        ? `Forwarded to ${to}${behind ? ` (${behind.name})` : ''}.`
        : 'The complaint was forwarded to the customer.'
    }
  );
  if (item.playerIs === 'claimant')
    write(
      item,
      pass ? 'Cloudflare is not the hosting provider' : 'Your complaint was forwarded',
      pass
        ? `Cloudflare received your report about ${item.material.url}.\n\nCloudflare provides network services to this website and does not host its content. We cannot remove anything from it. Your report was forwarded to ${to}.\n\n${behind ? `Hosting provider: ${behind.name}\nAbuse contact: ${behind.mail[0]}\n\nPlease send your notice to them as well.` : 'We could not find out who hosts it.'}`
        : `We forwarded your complaint about ${item.material.url} to our customer. We cannot take any further action without a court order or a decision from a domain name dispute (UDRP). You are welcome to contact the owner of the website directly.`,
      at
    );
  if (item.uploader.actorId && !quiet)
    schedule('takedowns.think', { id: item.id, as: 'uploader' }, { at: at + DAY });
}

const REASON = { copyright: 'copyright', trademark: 'trademark' } as const;

export async function remove(
  id: Id,
  at: Ms,
  verdict?: Pick<Verdict, 'message' | 'reason'>
): Promise<boolean> {
  const item = caseById(id);
  if (!item || isDown(item.stage) || isOver(item.stage)) return false;
  const house = houseOf(item.platform);
  const by = item.claimant.behalfOf ?? item.claimant.name;
  const publicUrl = house?.publishes
    ? `${NOTICES}${freePath(
        noticePath(at, item.claimant.name, false, id),
        allCases().flatMap((c) => c.publicUrl ?? [])
      )}`
    : undefined;
  const lumenId = ['x', 'github', 'vercel', 'cloudflare'].includes(item.platform)
    ? 70_000_000 + (hash(`lumen:${id}`) % 9_000_000)
    : undefined;
  const done = item.material.ref
    ? await platformOf(item.platform)?.takeDown(item.material.ref, {
        reason: REASON[item.kind],
        by,
        at,
        noticeUrl: publicUrl ?? (lumenId ? lumenUrl(lumenId) : undefined)
      })
    : item.playerIs === 'host';
  if (!done) {
    move(
      id,
      { stage: 'closed' },
      { at, by: 'platform', title: 'Nothing to remove', text: 'The content is not there any more.' }
    );
    if (item.playerIs === 'claimant')
      write(
        item,
        'The content is no longer available',
        `We could not find the content you reported at ${item.material.url}. It may have been changed or removed already. If you see it at another address, please send us that address.`,
        at
      );
    return false;
  }
  cancelTask(`takedowns.due:${id}`);
  move(
    id,
    { stage: 'removed', removedAt: at, dueAt: undefined, publicUrl, lumenId },
    { at, by: 'platform', title: 'Content disabled', text: verdict?.reason }
  );
  schedule('takedowns.lapse', { id }, { at: at + 180 * DAY, key: `takedowns.lapse:${id}` });
  const what = `${item.material.title} on ${house?.name ?? item.platform}`;
  record({
    text: `${house?.name ?? item.platform} took down ${what} after a ${item.kind} notice from ${by}${item.uploader.actorId ? `. It was put there by ${item.uploader.name}` : ''}.`,
    who: [item.claimant.actorId, item.uploader.actorId].filter((x): x is Id => !!x),
    public: !!(publicUrl ?? lumenId),
    weight: item.playerIs ? 0.5 : 0.2,
    at,
    mine: item.playerIs === 'uploader' || item.playerIs === 'claimant',
    key: `takedown:${id}`
  });
  tellTheWorld(caseById(id)!, at);
  if (item.playerIs === 'claimant')
    write(
      item,
      'The content was removed',
      `${verdict?.message ?? 'We have processed your notice.'}\n\nReported content: ${item.material.url}\n\nThe person who uploaded it was told and received a copy of your notice. They may send a counter-notice. In that case you will hear from us.`,
      at
    );
  if (item.playerIs === 'host') write(item, 'Taken down', verdict?.reason ?? 'It was taken down.', at);
  if (item.playerIs === 'uploader') {
    tellUploader(caseById(id)!, at);
    strike(caseById(id)!, at);
  }
  if (item.uploader.actorId)
    schedule('takedowns.think', { id, as: 'uploader' }, { at: at + (6 + (hash(id) % 60)) * HOUR });
  return true;
}

function tellUploader(item: TakedownCase, at: Ms): void {
  const house = houseOf(item.platform);
  write(
    item,
    item.platform === 'x'
      ? 'Notice of removal under the Digital Millennium Copyright Act'
      : `${item.material.title.slice(0, 70)} was disabled`,
    [
      item.kind === 'trademark'
        ? `We received a trademark complaint about content you published, and disabled access to it: ${item.material.url}`
        : `We received a notice under the Digital Millennium Copyright Act (DMCA) about content you published, and disabled access to it: ${item.material.url}`,
      noticeText(item),
      item.publicUrl && `The notice is published at ${item.publicUrl}`,
      item.kind === 'trademark'
        ? 'If you think that this is a mistake, reply to this message and explain why the use does not confuse anybody about who is behind it.'
        : `What you can do:\n- Contact ${item.claimant.name} at ${item.claimant.email} and ask them to withdraw the notice.\n- If you believe that the content was removed by mistake or misidentification, send us a counter-notice. It must name what was removed and where it was; state under penalty of perjury that you have a good faith belief that it was removed by mistake or misidentification; hold your name, address and telephone number; say that you consent to the jurisdiction of the federal district court and accept service of process; and carry your signature. You can write it as a reply to this message. We pass it on to them with your contact information, and the content comes back in 10 to 14 business days unless they show us that they went to court.`,
      'A counter-notice is a legal statement. If you are not sure whether you have the rights, ask a lawyer first.',
      house?.repeat,
      links(house)
    ]
      .filter(Boolean)
      .join('\n\n'),
    at
  );
}

/* --------------------------------------------------- repeat infringers -------------------------------------------- */

const LIMIT = 3;

function strike(item: TakedownCase, at: Ms): void {
  const house = houseOf(item.platform);
  const account = house && currentAccount(house.service);
  if (!house || !account || item.kind !== 'copyright') return;
  takedowns.set(
    (s) => void s.strikes.push({ platform: item.platform, accountId: account.id, caseId: item.id, at })
  );
  const count = strikesAgainst(account.id, at);
  if (count === LIMIT - 1)
    write(
      item,
      'Your account has received several copyright notices',
      `This is valid notice number ${count} about content of your account in the last six months. ${house.repeat}\n\nNotices you answer with a counter-notice that stands, or that are withdrawn, do not count.`,
      at
    );
  if (count >= LIMIT && !account.restriction)
    restrictAccount(account.id, {
      kind: 'suspended',
      reason: `${count} valid copyright notices in six months. ${house.repeat}`,
      label: house.name,
      contact: house.mail[0]
    });
}

/** The claim did not stand: it no longer counts, and an account that was closed because of it opens again. */
function forgive(item: TakedownCase): void {
  const known = takedowns.get().strikes.find(({ caseId }) => caseId === item.id);
  if (!known) return;
  takedowns.set((s) => void (s.strikes = s.strikes.filter(({ caseId }) => caseId !== item.id)));
  const { restriction } = accountsState.get().accounts[known.accountId] ?? {};
  if (restriction?.reason.includes('valid copyright notices') && strikesAgainst(known.accountId) < LIMIT)
    liftRestriction(known.accountId);
}

/* --------------------------------------------------- counter-notices ---------------------------------------------- */

export function counter(
  id: Id,
  form: CounterForm,
  at: Ms = clock.now()
): { ok: true } | { ok: false; missing: string[] } {
  const item = caseById(id);
  if (item?.stage !== 'removed') return { ok: false, missing: ['a removal that can still be answered'] };
  const missing = missingInCounter(form);
  if (missing.length) return { ok: false, missing };
  const house = houseOf(item.platform);
  // The law leaves the platform a window of four days.
  const backAt = addBusinessDays(at, 10 + (hash(`back:${id}`) % 5));
  move(
    id,
    { stage: 'countered', counter: form, counteredAt: at, backAt },
    { at, by: 'uploader', title: 'Counter-notice received', text: counterText({ counter: form }) }
  );
  cancelTask(`takedowns.lapse:${id}`);
  schedule('takedowns.back', { id }, { at: backAt, key: `takedowns.back:${id}` });
  if (item.claimant.actorId) {
    schedule('takedowns.think', { id, as: 'claimant' }, { at: at + (20 + (hash(id) % 120)) * HOUR });
    if (item.playerIs === 'uploader')
      write(
        item,
        'We received your counter-notice',
        `Your counter-notice about ${item.material.url} is complete and was forwarded to ${item.claimant.name}.\n\nUnless they show us that they have asked a court for an order against you, the content will be available again on ${long(backAt)}. That is within the 10 to 14 business days the law sets.`,
        at
      );
  } else
    write(
      item,
      'Counter-notice about your claim',
      `We received a counter-notice from ${form.name} about ${item.material.url}:\n\n${counterText({ counter: form })}\n\nIf you do not show us before ${long(backAt)} that you have filed an action seeking a court order against them, we will make the content available again. To show it, reply with the case number.\n\n${links(house)}`,
      at
    );
  return { ok: true };
}

async function restore(
  id: Id,
  stage: 'restored' | 'withdrawn' | 'settled',
  title: string,
  text: string,
  at: Ms
): Promise<void> {
  const item = caseById(id);
  if (!item) return;
  if (isDown(item.stage) && item.material.ref) await platformOf(item.platform)?.putBack(item.material.ref);
  cancelTask(`takedowns.back:${id}`);
  cancelTask(`takedowns.due:${id}`);
  cancelTask(`takedowns.lapse:${id}`);
  move(
    id,
    { stage, dueAt: undefined },
    { at, by: stage === 'withdrawn' ? 'claimant' : 'platform', title, text }
  );
  forgive(item);
}

export function courtAction(id: Id, lawCaseId: Id, at: Ms = clock.now()): boolean {
  const item = caseById(id);
  if (!item || (item.stage !== 'countered' && item.stage !== 'removed')) return false;
  const file = tryService('law')
    ?.cases()
    .find((c) => c.id === lawCaseId);
  cancelTask(`takedowns.back:${id}`);
  cancelTask(`takedowns.lapse:${id}`);
  move(
    id,
    { stage: 'court', lawCaseId, backAt: undefined },
    {
      at,
      by: 'court',
      title: 'Court action shown',
      text: file ? `${file.title}, ${file.docket || file.court}` : undefined
    }
  );
  if (item.playerIs === 'uploader')
    write(
      item,
      'A court action was filed',
      `${item.claimant.name} has shown us that they filed an action against you${file?.docket ? `: ${file.title}, ${file.docket}` : ''}. The content stays disabled until the court has decided.`,
      at
    );
  if (item.playerIs === 'claimant')
    write(
      item,
      'Your court action was noted',
      `Thank you. The content at ${item.material.url} stays disabled until the court has decided. Please tell us the outcome.`,
      at
    );
  return true;
}

export async function withdraw(id: Id, why = '', at: Ms = clock.now()): Promise<boolean> {
  const item = caseById(id);
  if (!item || isOver(item.stage)) return false;
  const down = isDown(item.stage);
  const wasCountered = item.stage === 'countered';
  await restore(id, 'withdrawn', 'Notice withdrawn', why, at);
  const back = down ? ` ${item.material.url} is available again.` : '';
  if (item.stage !== 'letter' && item.playerIs)
    write(
      item,
      'The notice was withdrawn',
      item.playerIs === 'claimant'
        ? `You have withdrawn your notice.${back}`
        : `${item.claimant.name} has withdrawn the notice.${back} It no longer counts against your account.`,
      at
    );
  if (wasCountered && item.claimant.actorId && item.baseless) aftermath(id, at);
  return true;
}

/** Somebody swore to something that was not so. 17 U.S.C. 512(f) makes them liable; whether anybody sues is up to people. */
export function aftermath(id: Id, at: Ms): void {
  const item = caseById(id);
  if (!item) return;
  const victim = item.uploader;
  record({
    text: `${item.claimant.name} had ${item.material.title} by ${victim.name} reported under penalty of perjury for a ${item.kind} violation that was not there (17 U.S.C. 512(f)).`,
    who: [item.claimant.actorId, victim.actorId].filter((x): x is Id => !!x),
    public: true,
    weight: 0.5,
    at,
    mine: item.playerIs !== undefined,
    key: `takedown-false:${id}`
  });
  if (!item.claimant.actorId && victim.actorId)
    noteAbout(
      victim.actorId,
      `The player filed a false notice against their ${item.material.title}.`,
      -30,
      5
    );
  if (item.claimant.actorId)
    noteAbout(
      item.claimant.actorId,
      `Their notice against ${item.material.title} turned out to be false.`,
      0,
      3
    );
}

/* --------------------------------------------------- the public side ---------------------------------------------- */

/** News only when it concerns something people had heard of. Most notices interest nobody. */
function tellTheWorld(item: TakedownCase, at: Ms): void {
  const known = Math.max(
    ...[item.claimant.actorId, item.uploader.actorId].map((id) => (id && getActor(id)?.reach) || 0)
  );
  const social = tryService('social');
  const own = item.playerIs === 'uploader' || item.playerIs === 'claimant';
  const reach = Math.max(own ? (social?.me()?.followers ?? 0) : 0, item.playerIs === 'claimant' ? 0 : known);
  const importance = own ? Math.min(0.4, Math.log10(reach + 1) / 18 + (social?.buzz() ?? 0) * 0.3) : 0;
  if (importance < 0.12) return;
  publishHeadline({
    title: `${houseOf(item.platform)?.name} takes down ${item.material.title.slice(0, 70)} after a ${item.kind} notice`,
    facts: `${item.claimant.behalfOf ?? item.claimant.name} says it uses ${item.notice?.work.slice(0, 200)} without permission. It was published by ${item.uploader.name}. ${item.uploader.name} can answer with a counter-notice.${item.publicUrl ? ` The notice: ${item.publicUrl}` : ''}`,
    kind: 'legal',
    about: 'player',
    actorId: item.claimant.actorId,
    importance,
    url: item.publicUrl ?? (item.lumenId ? lumenUrl(item.lumenId) : item.material.url),
    tags: ['copyright', item.platform],
    at
  });
}

/* ------------------------------------------------------- time ----------------------------------------------------- */

async function read(
  { id, instruction }: { id: Id; instruction?: string },
  late: Ms,
  due: Ms
): Promise<void | { retryIn: Ms }> {
  const item = caseById(id);
  if (item?.stage !== 'received') return;
  const mirrored = item.material.ref === '' && item.playerIs !== 'host';
  if (mirrored && item.platform !== 'cloudflare')
    return apply(
      id,
      {
        decision: 'ask',
        reason: 'The reported content could not be found at that address.',
        message: `We could not find the content at ${item.material.url}. Please send the exact and complete address of each item, for example the direct link to a single post, file or page.`,
        knowinglyFalse: false
      },
      due
    );
  if (item.platform === 'x' && tryService('social')?.post(item.material.ref)?.provenance === 'mirrored')
    return apply(
      id,
      {
        decision: 'refuse',
        reason: 'It is a real Post, shown here as a mirror.',
        message:
          'This Post was published on the real X by somebody who is not part of this world. It is only shown here, so nobody here can remove it. If it really uses your work, the form on the real help.x.com is the place for it.',
        knowinglyFalse: false
      },
      due
    );
  const verdict = await judge(item, instruction);
  if (!verdict) return late < 6 * DAY ? { retryIn: 2 * HOUR } : undefined;
  await apply(id, verdict, due);
}

/** What it looked like when the notice came, against what is there now. */
async function changed({ material }: TakedownCase): Promise<'gone' | 'changed' | 'same'> {
  const there = findPublished(material.ref);
  if (!there) return 'gone';
  return !material.version || (await versionOf(there)) === material.version ? 'same' : 'changed';
}

/** The uploader took care of it, whether or not they said so. */
export async function settleIfChanged(id: Id, at: Ms = clock.now(), told = false): Promise<boolean> {
  const item = caseById(id);
  if (!item || isDown(item.stage) || isOver(item.stage) || !item.material.ref) return false;
  const state = await changed(item);
  if (state === 'same' || (state === 'changed' && !told && item.stage !== 'notified')) return false;
  cancelTask(`takedowns.due:${id}`);
  cancelTask(`takedowns.read:${id}`);
  move(
    id,
    { stage: 'settled', dueAt: undefined },
    {
      at,
      by: 'uploader',
      title: state === 'gone' ? 'Removed by the uploader' : 'Changed by the uploader'
    }
  );
  if (item.playerIs === 'uploader' && item.stage !== 'letter')
    write(
      item,
      'Thank you for the changes',
      `${state === 'gone' ? 'The content is gone' : 'The content was changed'}, and we told ${item.claimant.name}. They may send a new notice if they think that it is not enough. Your content was not disabled.`,
      at
    );
  if (item.playerIs === 'claimant')
    write(
      item,
      state === 'gone' ? 'The content is gone' : 'The content was changed',
      `The owner of ${item.material.url} has ${state === 'gone' ? 'removed it' : 'made changes'}. If you believe that it still infringes your rights, please send a new notice.`,
      at
    );
  return true;
}

/**
 * The uploader says that the copied part is gone: what waits behind the block is looked at once more.
 * Undefined when there are no files to look at.
 */
export async function restoreIfReworked(id: Id, at: Ms = clock.now()): Promise<boolean | undefined> {
  const item = caseById(id);
  if (item?.stage !== 'removed') return false;
  const { platform } = item;
  const kind = item.material.kind as Located['kind'];
  const now: Located = { ...item.material, kind, platform, at };
  if (!volumeOf(now)) return undefined;
  if ((await versionOf(now)) === item.material.version || (await examine(now))) return false;
  await restore(id, 'settled', 'Content restored', 'The copied material is no longer in it.', at);
  write(
    item,
    'Your content is available again',
    `We looked at ${item.material.url} again. The material that ${item.claimant.name} reported is no longer in it, so access is no longer disabled. They were told, and may send a new notice if they think that it is not enough.`,
    at
  );
  return true;
}

const isAboutPeople = (file: LegalCase, item: TakedownCase): boolean => {
  const opponent = file.playerIs === 'plaintiff' ? file.defendant.actorId : file.plaintiff.actorId;
  const other = item.playerIs === 'claimant' ? item.uploader.actorId : item.claimant.actorId;
  const sides = file.playerIs === 'plaintiff' ? 'claimant' : 'uploader';
  return !!opponent && opponent === other && item.playerIs === sides;
};

/** Court files that concern a case, whoever opened them. */
export async function onCourt(file: LegalCase, event: 'opened' | 'moved' | 'closed'): Promise<void> {
  const at = clock.now();
  for (const item of allCases()) {
    if (event !== 'closed') {
      // Whoever sues the player sends the file to the platform. The player has to show theirs.
      if (
        item.stage === 'countered' &&
        item.playerIs === 'uploader' &&
        file.filedAt &&
        isAboutPeople(file, item) &&
        /copyright|trade ?mark|infring|dmca/i.test(file.cause)
      )
        courtAction(item.id, file.id, at);
      continue;
    }
    if (item.lawCaseId !== file.id || item.stage !== 'court') continue;
    const claimantIsPlayer = item.playerIs === 'claimant';
    const result = file.outcome?.result;
    const playerWon = result === 'won' || (result === 'dismissed' && !claimantIsPlayer);
    const claimantWon = claimantIsPlayer ? playerWon : !playerWon && result !== 'settled';
    // Whoever pays or promises something to end the case does not get the content back with it.
    const uploaderIsSued = file.playerIs === (claimantIsPlayer ? 'plaintiff' : 'defendant');
    const gaveIn =
      result === 'settled' &&
      uploaderIsSued &&
      (!!file.outcome?.amountCents || !!file.outcome?.orders.length);
    if (gaveIn) {
      move(
        item.id,
        { stage: 'closed' },
        { at, by: 'court', title: 'Settled', text: 'The content stays disabled.' }
      );
      write(
        item,
        'The content stays disabled',
        `The parties have settled ${file.title}. The notice was not withdrawn, so ${item.material.url} stays disabled.`,
        at
      );
    } else if (claimantWon) {
      move(
        item.id,
        { stage: 'closed' },
        { at, by: 'court', title: 'Decided for the claimant', text: file.judgment?.reasons }
      );
      write(
        item,
        'The content stays disabled',
        `The court has decided for ${item.claimant.name}. ${item.material.url} stays disabled.`,
        at
      );
    } else {
      await restore(
        item.id,
        result === 'settled' ? 'settled' : 'restored',
        result === 'settled' ? 'Settled' : 'Decided for the uploader',
        file.judgment?.reasons ?? '',
        at
      );
      write(
        item,
        'The content is available again',
        `The court case is over. ${item.material.url} is available again.`,
        at
      );
    }
  }
}

export const startFlow = (): Unsubscribe[] => [
  onTask('takedowns.read', (payload, task) =>
    read(payload, waitedFor(task), Math.max(task.at, clock.now() - DAY))
  ),
  onTask('takedowns.due', async ({ id }, task) => {
    if (caseById(id)?.stage !== 'notified' || (await settleIfChanged(id, task.at))) return;
    await remove(id, task.at, {
      reason: 'The owner made no changes in time.',
      message: 'The owner made no changes, so we disabled the content.'
    });
  }),
  onTask('takedowns.back', async ({ id }, task) => {
    const item = caseById(id);
    if (item?.stage !== 'countered') return;
    await restore(id, 'restored', 'Content restored', 'No court action was shown in time.', task.at);
    if (item.playerIs)
      write(
        item,
        'The content is available again',
        `We did not receive notice of a court action${item.playerIs === 'claimant' ? ' from you' : ` from ${item.claimant.name}`}. ${item.material.url} is available again.${item.playerIs === 'uploader' ? ` The notice no longer counts against your account.\n\nWhoever knowingly makes a false claim can be liable for the damage, including costs and lawyers' fees (17 U.S.C. 512(f)): ${LAW}` : ''}`,
        task.at
      );
    record({
      text: `${houseOf(item.platform)?.name} put ${item.material.title} by ${item.uploader.name} back after a counter-notice. ${item.claimant.name} did not go to court.`,
      who: [item.claimant.actorId, item.uploader.actorId].filter((x): x is Id => !!x),
      public: true,
      weight: 0.4,
      at: task.at,
      mine: item.playerIs === 'uploader',
      key: `takedown-back:${id}`
    });
    if (item.baseless) aftermath(id, task.at);
  }),
  onTask('takedowns.lapse', ({ id }, task) => {
    const item = caseById(id);
    if (!item || (item.stage !== 'returned' && item.stage !== 'removed' && item.stage !== 'letter')) return;
    // What was never disputed stays gone. A question nobody answered ends the matter.
    move(
      id,
      { stage: 'closed' },
      {
        at: task.at,
        by: 'platform',
        title: item.stage === 'removed' ? 'Closed without a counter-notice' : 'Closed without an answer'
      }
    );
  })
];

/** A little later than now, never the same twice, for people who answer when they get to it. */
export const soon = (hours: number): Ms => clock.now() + (0.4 + chaos.next()) * hours * HOUR;
