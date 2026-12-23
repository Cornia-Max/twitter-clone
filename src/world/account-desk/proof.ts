import { oneLine } from '@/brain/quote';
import { agreements } from '../agreements';
import { inHomeTime } from '../brief';
import { usd } from '../money';
import { checkFiles, readFiles } from '../papers/read';
import { getActor } from '../actors';
import { customers } from './files';
import { cabinet } from '../papers/state';
import { currentCompany } from '../company';
import { clock, DAY } from '@/kernel/clock';
import type { CustomerFile, Handed, Requirement } from '@/contracts/account-desk';
import type { Id } from '@/contracts/common';
import type { Sent } from '../papers/read';

const day = (at: number): string => inHomeTime(at, { month: 'short', day: 'numeric', year: 'numeric' });

const fileIn = ({ name, url, mime = '', sizeBytes = 0 }: Handed): Sent | undefined =>
  url ? { name, url, mime, sizeBytes } : undefined;

/** Everything that came through the page and is not settled yet, opened again for whoever decides. */
export async function readHanded(file: CustomerFile | undefined): Promise<string> {
  const open = (file?.handed ?? []).filter(({ requirementId }) => {
    const one = file!.requirements.find(({ id }) => id === requirementId);
    return !requirementId || (one && one.state !== 'accepted');
  });
  // Handed in a second time for the same point: the newest counts.
  const now = open
    .filter(
      (one, i) =>
        !one.requirementId ||
        !open.slice(i + 1).some((later) => later.requirementId === one.requirementId && later.at > one.at)
    )
    .slice(-12);
  if (!now.length) return '';
  const files = now.flatMap((one) => fileIn(one) ?? []);
  const each = Math.max(900, Math.min(2600, Math.floor(16_000 / now.length)));
  const lines = await Promise.all(
    now.map(async (one) => {
      const wanted = file!.requirements.find(({ id }) => id === one.requirementId);
      const sent = fileIn(one);
      const what = sent
        ? await readFiles([sent], { each, all: each })
        : `Written: ${oneLine((one.text ?? '').slice(0, 2000))}`;
      return `[${day(one.at)}] ${wanted ? `For "${oneLine(wanted.text)}": ` : ''}${what}`;
    })
  );
  const checked = files.length ? await checkFiles(files).catch(() => '') : '';
  return [...lines, checked].filter(Boolean).join('\n');
}

const FUNDS = /\b(?:bank (?:letter|statement|reference|confirmation)|proof of funds)\b/i;
export const asksForFunds = ({ text }: Pick<Requirement, 'text'>): boolean => FUNDS.test(text);

/**
 * What the bank letter shows that this organisation has accepted. A record that only says "covers the deposit" makes
 * whoever reads it next believe that it covers exactly that, and they ask for another one.
 */
export function fundsOnFile(file: CustomerFile | undefined): { cents: number; at: number } | undefined {
  const company = currentCompany();
  const known = [
    ...(file?.requirements ?? []),
    ...(file?.earlier ?? []).flatMap(({ requirements }) => requirements)
  ];
  if (!file || !company || !known.some((one) => one.state === 'accepted' && asksForFunds(one)))
    return undefined;
  const letter = Object.values(cabinet.get().items)
    .filter(
      ({ companyId, kind, text, at }) =>
        companyId === company.id &&
        kind === 'bank_letter' &&
        !!text &&
        at <= (file.decidedAt ?? clock.now()) &&
        at > clock.now() - 90 * DAY
    )
    .sort((a, b) => b.at - a.at)[0];
  const total = letter?.text!.match(/\bTotal\s+\$([\d,]+(?:\.\d\d)?)/)?.[1];
  return total ? { cents: Math.round(Number(total.replace(/,/g, '')) * 100), at: letter.at } : undefined;
}
export const fundsLine = (file: CustomerFile): string | false => {
  const seen = fundsOnFile(file);
  return (
    !!seen &&
    `The bank letter on file is of ${day(seen.at)} and shows ${usd(seen.cents)} in the account. It is good for whatever that covers.`
  );
};

const plain = (text: string): string => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;

/**
 * What another organisation says when somebody rings there about a paper of theirs: the contract is real, the invoice is
 * open. Only about those the player has named.
 */
export function othersConfirm(actorId: Id, said: string): string {
  const text = plain(said);
  const named = (name: string): boolean => name.length > 3 && text.includes(plain(name));
  const lines = [
    ...Object.values(agreements.get().items)
      .filter(
        ({ counterpartyId, counterpartyName, status }) =>
          counterpartyId !== actorId && status === 'signed' && named(counterpartyName)
      )
      .slice(-3)
      .map(
        ({ title, counterpartyName, signedAt }) =>
          `${counterpartyName}: the contract "${title}" with this customer is genuine and signed by both${signedAt ? ` on ${day(signedAt)}` : ''}.`
      ),
    ...Object.values(customers.get().files).flatMap((file) => {
      const name = getActor(file.actorId)?.name ?? '';
      return file.actorId === actorId || !named(name)
        ? []
        : file.invoices
            .slice(-3)
            .map(
              (one) =>
                `${name}: ${one.kind} ${one.number} over ${usd(one.amountCents)} (${one.text}) is genuine, ${one.status === 'open' ? `open and due ${day(one.dueAt)}` : one.status}.`
            );
    })
  ];
  return lines.length
    ? `<confirmed_by_others>\nYou can ask the others named here at any time. They have answered:\n${lines.map(oneLine).join('\n')}\n</confirmed_by_others>`
    : '';
}
