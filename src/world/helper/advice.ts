import { z } from 'zod';
import { brain } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { clock } from '@/kernel/clock';
import { worldBrief } from '@/world/brief';
import { checked, once, problemOf, VOICE } from './answers';
import { cabinet, conversation, knowledge, manner, purse } from './facts';
import { helper, keyOf, placeOf, readTalk, work } from './state';
import { stepsOf } from './steps';
import type { Advice, Course, HelperApp } from './types';

const ADVISE = `${VOICE}

Now the person asks you: what should I do? Think it through for them, on their side, like a friend who has run companies: candid, concrete, short. No lecture, no "it depends", no praise. You write to them ("you").
wants: what the other side is after, and what they would probably settle for. One or two sentences.
stake: what the person can lose or win here, in money and in trust, with the numbers that are given (<money>, <contracts_with_them>, <conversation>). One or two sentences. How big it is for them.
Time: hold every deadline against Now, in the other side's time zone. One that has passed is over: say so, and what that means.
courses: two to four things they could really do now, each a different decision, none a straw man. title: under eight words, as an order ("Turn it down and name $2M"). follows: what probably comes of it, good and bad, one or two sentences. step: the id from <steps> that does it; "answer" sends the message in answer. answer: the message for it, following everything said above about messages, also next to another step when a word belongs to it; null when nothing is written. A sum or date you propose yourself has to stand in title too, so that they see it before they send it. hours: only for "remind", counted from Now and before the deadline; the title then names no other time.
best: number of the course you would take, 1 for the first. why: the reason that decides it, one or two sentences.
sure: "sure", "leaning" or "guess": how sure you really are. Mostly it is "leaning".
unknown: what you do not know and what would change your mind, one sentence. You cannot look into the other side: say "probably" about what they think.
Money in <money> is for you alone and never goes into an answer.`;

export const advise = (app: HelperApp, ref: string, again = false): Promise<Advice | undefined> =>
  once(`advise:${app}:${ref}`, async () => {
    const key = keyOf({ app, ref });
    const talk = await readTalk(app, ref);
    if (!talk?.lines.length) return undefined;
    const kept = helper.get().advice[key];
    if (kept?.stamp === talk.stamp && !again) return kept;
    work(key, 'advise');
    try {
      const steps = stepsOf(talk);
      const ids = [...(talk.closed ? [] : ['answer']), ...steps.map(({ id }) => id)];
      const known = `${knowledge(talk)}\n${purse()}`;
      const said = await brain.json({
        task: 'helper.advice',
        lane: 'live',
        system: ADVISE,
        maxTokens: 3000,
        prompt: [
          worldBrief({ insider: true, news: 4 }),
          known,
          cabinet(talk),
          manner(talk, helper.get().raw),
          `<place>\n${talk.place}${talk.maxLength ? ` At most ${talk.maxLength} characters.` : ''}\n</place>`,
          `<steps>\n${[...(talk.closed ? [] : ['answer: sends the message in answer']), ...steps.map(({ id, what }) => oneLine(`${id}: ${what}`))].join('\n')}\n</steps>`,
          talk.warning && `<noticed>\n${talk.warning}\n</noticed>`,
          talk.subject && `Subject: ${quoted(talk.subject)}`,
          conversation(talk)
        ]
          .filter(Boolean)
          .join('\n'),
        schema: z.object({
          warning: z.string().nullable(),
          wants: z.string(),
          stake: z.string(),
          courses: z.array(
            z.object({
              title: z.string(),
              follows: z.string(),
              step: z.enum(ids as [string, ...string[]]),
              hours: z.number().nullable(),
              answer: z
                .object({ text: z.string(), means: z.string().nullable(), papers: z.array(z.string()) })
                .nullable()
            })
          ),
          best: z.number(),
          why: z.string(),
          sure: z.enum(['sure', 'leaning', 'guess']),
          unknown: z.string()
        })
      });
      const courses = said.courses
        .filter(({ title, step, answer }) => title.trim() && (step !== 'answer' || answer?.text.trim()))
        .slice(0, 4)
        .map((c): Course => {
          const course: Course = { title: c.title.trim(), follows: c.follows.trim(), step: c.step };
          if (c.answer?.text.trim() && !talk.closed)
            // What the title names is a proposal the player reads before they send it.
            course.answer = checked(talk, c.answer, c.title, {
              said: c.title,
              known: withoutPurse(known)
            });
          if (c.hours) course.hours = c.hours;
          return course;
        });
      if (!courses.length) {
        work(key, null, 'That did not work. Try again.');
        return undefined;
      }
      const advice: Advice = {
        stamp: talk.stamp,
        at: clock.now(),
        wants: said.wants.trim(),
        stake: said.stake.trim(),
        courses,
        best: Math.min(courses.length, Math.max(1, Math.round(said.best))) - 1,
        why: said.why.trim(),
        sure: said.sure,
        unknown: said.unknown.trim(),
        warning: talk.warning ?? (said.warning?.trim() || undefined)
      };
      helper.set((s) => void (s.advice[key] = advice));
      work(key, null);
      return advice;
    } catch (error) {
      work(key, null, problemOf(error));
      return undefined;
    }
  });

/** A balance that slips into an answer is one nobody gave: it becomes a gap. */
const withoutPurse = (known: string): string => known.replace(/<money>[\s\S]*?<\/money>/, '');

/** Does what a course says. Only ever called by a tap of the player. Returns what came of it; throws with the reason. */
export async function take(app: HelperApp, ref: string, index: number, text?: string): Promise<string> {
  const key = keyOf({ app, ref });
  const course = helper.get().advice[key]?.courses[index];
  const talk = await readTalk(app, ref);
  if (!course || !talk) throw new Error('This conversation is gone.');
  let done = '';
  const words = text ?? course.answer?.text;
  if (course.step === 'answer') {
    const problem = await placeOf(app)?.send(ref, words ?? '', course.answer?.papers ?? []);
    if (problem) throw new Error(problem);
    done = 'Sent.';
  } else {
    const step = stepsOf(talk).find(({ id }) => id === course.step);
    if (!step) throw new Error('That is not possible any more.');
    done = await step.run({ text: course.title, hours: course.hours });
  }
  if (done) helper.set((s) => void (s.advice[key] && (s.advice[key].done = course.title)));
  return done;
}
