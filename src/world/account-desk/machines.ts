import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { inHomeTime } from '../brief';
import { orgOf } from '../orgs';
import { atHome } from '../ringing';
import { changeFile, fileOf, homeOf } from './files';
import type { CustomerFile, CustomerMachines } from '@/contracts/account-desk';
import type { Ability, Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { GpuSku } from '@/contracts/compute';

/*
 * A company that rents out machines and has no app here hands them over all the same: from the first day on they stand in
 * the customer area on its website and answer to ssh like every other machine.
 */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'account.machines': { actorId: Id; id: Id; step: 'open' | 'month' | 'end' };
  }
}

/** They have a console of their own here, or rent out no GPUs at all. */
const ELSEWHERE = /(?:^|\.)(?:runpod|vast|spheron|vercel|cloudflare|namecheap)\./;
const MOST = 4096;
const date = (at: Ms): string => inHomeTime(at, { month: 'long', day: 'numeric', year: 'numeric' });
const count = (n: number): string => n.toLocaleString('en-US');
export const inWords = ({ gpuCount, gpuName }: CustomerMachines): string => `${count(gpuCount)}x ${gpuName}`;
export const nodesOf = (gpuCount: number): number => Math.ceil(gpuCount / 8);

export const machinesOf = (file: CustomerFile | undefined): CustomerMachines[] =>
  (file?.machines ?? []).filter(({ status }) => status !== 'ended');

export function setMachines(actorId: Id, id: Id, patch: Partial<CustomerMachines>): void {
  changeFile(actorId, (file) => {
    const one = file.machines?.find((m) => m.id === id);
    if (one) Object.assign(one, patch);
    if (one && patch.status === 'ended') file.bookings = file.bookings.filter((b) => b.id !== id);
  });
}

/** 'h100-sxm, 2027-02-01 to 2027-05-02' */
function readOrder(cards: GpuSku[], text = ''): { sku: GpuSku; from: Ms; until: Ms } | string {
  const wanted = text.toLowerCase();
  const sku = [...cards].sort((a, b) => b.id.length - a.id.length).find(({ id }) => wanted.includes(id));
  if (!sku) return `text names the card by its id: ${cards.map(({ id }) => id).join(', ')}`;
  const [first, last] = [...text.matchAll(/\d{4}-\d{2}-\d{2}/g)].map(([day]) => atHome(day, 9, 0));
  if (!first || !last) return 'write the first and the last day as YYYY-MM-DD';
  if (last <= Math.max(first, clock.now()))
    return 'the last day has to come after the first one and after today';
  return { sku, from: Math.max(first, clock.now() + 60_000), until: last };
}

export function machineChanges(actor: Actor, hasApp: boolean): Ability[] {
  const cards = (tryService('compute')?.skus() ?? []).filter(({ id }) => !/^tpu/.test(id));
  if (
    hasApp ||
    orgOf(actor)?.sector !== 'cloud' ||
    ELSEWHERE.test(homeOf(actor) ?? '') ||
    !cards.length ||
    !tryService('cloud')
  )
    return [];
  const mine = machinesOf(fileOf(actor.id));
  const there = mine
    .map((one) => `${inWords(one)} from ${date(one.from)} to ${date(one.until)}, ${one.status}`)
    .join('; ');
  const list: Ability[] = [
    {
      id: 'hand_over_machines',
      what: `set up the GPU machines this customer has ordered. On the first day they are handed over by themselves: the customer finds every node in the customer area and logs in by ssh. The only way for them to get machines from you, and never a line in bookings beside it. Only when everything they had to sign and to pay first is there, together with the approval or after it. text: id of the card, first day, last day, like "h100-sxm, 2027-02-01 to 2027-05-02". amount: how many GPUs in all. Cards: ${cards.map(({ id }) => id).join(', ')}.${there ? ` Set up already: ${there}. A new one of the same card and first day takes the place of the old one.` : ''}`,
      allow: ({ text, amount = 0 }) => {
        if (!Number.isInteger(amount) || amount < 1) return 'amount is the number of GPUs';
        if (amount > MOST) return `at most ${count(MOST)} GPUs for one customer`;
        const order = readOrder(cards, text);
        return typeof order === 'string' ? order : true;
      },
      run: ({ text, amount = 0 }) => {
        const order = readOrder(cards, text);
        if (typeof order === 'string') return order;
        const { sku, from, until } = order;
        const id = newId('clu');
        const one: CustomerMachines = {
          id,
          skuId: sku.id,
          gpuName: sku.name,
          gpuCount: amount,
          from,
          until,
          status: 'held'
        };
        const same = mine.filter(
          (m) => m.status === 'held' && m.skuId === sku.id && Math.abs(m.from - from) < 2 * DAY
        );
        for (const old of same) cancelTask(`machines:${old.id}`);
        changeFile(actor.id, (file) => {
          file.machines = [...(file.machines ?? []).filter((m) => !same.some((old) => old.id === m.id)), one];
          // The line somebody wrote by hand for the same machines says it less exactly.
          const number = new RegExp(`(?<![\\d,.])(?:${amount}|${count(amount)})(?![\\d,.])`);
          file.bookings = file.bookings.filter(
            (b) => !same.some((old) => old.id === b.id) && !number.test(b.what)
          );
          file.bookings.push({
            id,
            what: `${inWords(one)}, ${nodesOf(amount)} nodes`,
            from,
            until,
            status: 'held'
          });
        });
        schedule(
          'account.machines',
          { actorId: actor.id, id, step: 'open' },
          { at: from, key: `machines:${id}` }
        );
        return `${inWords(one)} are set up for ${date(from)} to ${date(until)}.`;
      }
    }
  ];
  const act = (id: string, status: CustomerMachines['status'][], what: string, run: () => string): void => {
    if (mine.some((one) => status.includes(one.status))) list.push({ id, what: `${what} (${there})`, run });
  };
  const each = (status: CustomerMachines['status'][], patch: Partial<CustomerMachines>): string => {
    const hit = mine.filter((one) => status.includes(one.status));
    for (const { id } of hit) setMachines(actor.id, id, patch);
    return hit.map(inWords).join(', ');
  };
  act(
    'switch_machines_off',
    ['running'],
    'switch the machines of this customer off, for example because an invoice stays unpaid after a warning. Their disks are kept. text: why',
    () => `${each(['running'], { status: 'off' })} switched off.`
  );
  act(
    'switch_machines_on',
    ['off'],
    'switch the machines of this customer on again',
    () => `${each(['off'], { status: 'running' })} switched on again.`
  );
  act(
    'take_machines_back',
    ['held', 'running', 'off'],
    'take the machines back for good, with everything on their disks, when the contract is over or was cancelled. text: why',
    () => `${each(['held', 'running', 'off'], { status: 'ended' })} taken back.`
  );
  return list;
}
