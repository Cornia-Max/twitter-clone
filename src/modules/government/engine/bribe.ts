import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, rememberActor } from '@/world/actors';
import { deliverEmail, playerEmail } from '@/world/comms';
import { criminalLaw } from '@/world/criminal-law';
import { countryName } from '@/world/governments';
import { record } from '@/world/journal';
import { getPlayer, playerName } from '@/world/player';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/* Whoever offers an official money has a prosecutor at the desk a few days later, and it is the one at home: paying the
 * official of another country is a crime where one lives, and that is where the foreign police send the letter. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'government.police': { ref: Id; country: string; office: string; act: string; letter: string };
  }
}

export function refer(input: { country: string; office: string; act: string; letter: string; at: Ms }): void {
  const { country, office, act, letter, at } = input;
  const ref = newId('bribe');
  tryService('justice')?.note({
    office: 'police',
    kind: 'report',
    ref,
    by: office,
    text: `${office} (${countryName(country)}) reported that ${playerName()} offered an advantage to an official over "${act}".`,
    at
  });
  record({
    text: `${office} passed a letter from ${playerName()} on to the police: it offered an official something for a decision on "${act}".`,
    who: [],
    weight: 0.6,
    at
  });
  schedule(
    'government.police',
    { ref, country, office, act, letter: letter.slice(0, 1200) },
    { at: at + chaos.float(1, 4) * DAY }
  );
}

const DESK = `You are the prosecutor on duty for corruption offences in the country of the suspect. A government office has sent you a letter in which somebody seems to offer an advantage for an official decision, at home or in another country. Read the exact words. Bribing an official of another country is an offence at home too, and an offer is enough, nothing has to be paid.
does: nothing when the words are only clumsy (an investment, jobs, a gift to a party, a joke), warning for something small or unclear, charge when money or a favour was offered for a decision.
offence: the name of the offence in this country's law, a few words. text: for a warning the letter to the person, 50 to 90 words, sober, full name without Mr or Ms, no invented person; for a charge what is alleged, two or three factual sentences with the words that were used in quotation marks.`;

async function consider(
  { ref, country, office, act, letter }: Parameters<typeof refer>[0] & { ref: Id },
  at: Ms
): Promise<void> {
  const home = getPlayer()?.home;
  if (!home) return;
  const { prosecution } = criminalLaw(home.countryCode);
  const said = await brain.json({
    task: 'government.police',
    lane: 'react',
    system: DESK,
    maxTokens: 500,
    prompt: `You: ${prosecution.title}, ${prosecution.office}, ${home.country}.
The suspect: ${playerName()}, lives in ${home.city}, ${home.country}.
Sent by: ${office}, ${countryName(country)}. It was about: ${oneLine(act)}.
<letter>
${oneLine(letter)}
</letter>`,
    schema: z.object({
      does: z.enum(['nothing', 'warning', 'charge']),
      offence: z.string(),
      text: z.string()
    })
  });
  const text = said.text.trim();
  if (said.does === 'nothing' || !text) return;
  const abroad = country !== home.countryCode;
  const facts = `${text}${abroad ? ` The letter was handed over by ${office}, ${countryName(country)}, by way of the foreign ministry.` : ''}`;
  tryService('justice')?.note({
    office: 'police',
    kind: said.does === 'charge' ? 'charge' : 'warning',
    ref,
    by: prosecution.office,
    text: `${said.offence.trim()}: ${facts}`,
    at
  });
  if (said.does === 'charge') {
    const id = `org:prosecution.${home.countryCode.toLowerCase()}`;
    const actor =
      getActor(id) ??
      rememberActor({
        id,
        kind: 'org',
        name: prosecution.office,
        real: true,
        simulatable: true,
        handles: {},
        headline: `Public prosecution, ${home.country}`,
        location: home.country,
        interests: [],
        voice: 'official, exact, short',
        traits: {
          warmth: 0.2,
          skepticism: 0.9,
          humor: 0,
          generosity: 0.1,
          techSavvy: 0.4,
          temper: 0.2,
          activity: 0.5
        },
        reach: 20_000,
        relation: { sentiment: 0, familiarity: 0, notes: [] }
      });
    tryService('law')?.open({
      kind: 'criminal',
      cause: said.offence.trim().slice(0, 90) || 'offering an advantage to an official',
      facts,
      demandCents: 5_000_000,
      playerIs: 'defendant',
      actorId: actor.id,
      papers: [{ title: `Letter to ${office}`, text: letter }],
      at
    });
  } else if (playerEmail())
    deliverEmail({
      from: {
        name: prosecution.office,
        email: `registry@${prosecution.domain ?? `prosecution.${home.countryCode.toLowerCase()}.example`}`
      },
      subject: `Warning: ${said.offence.trim().slice(0, 80)}`,
      text: `*Simulated letter, written by AI for this game. No real office sent it.*\n\n${text}`,
      category: 'primary',
      important: true,
      provenance: 'simulated',
      at
    });
}

export const startPolice = (): Unsubscribe =>
  onTask('government.police', async (payload, task) => {
    try {
      await consider({ ...payload, at: task.at }, task.at);
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      if (error.problem !== 'refused' && waitedFor(task) < 60 * DAY) return { retryIn: 3 * HOUR };
    }
    return undefined;
  });
