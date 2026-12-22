import { oneLine } from '@/brain/quote';
import { brainAvailable } from '@/brain';
import { MINUTE } from '@/kernel/clock';
import { cancelTask, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, noteAbout } from '@/world/actors';
import { inHomeTime } from '@/world/brief';
import { deliverEmail, playerEmail } from '@/world/comms';
import { enact } from '@/world/deeds';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { laterOn } from './read';
import { sideBySide } from './picture';
import { changeById, editMatter, matterById, saidById } from './state';
import { isOurs, nameOf, PLAYER } from './subjects';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Matter } from './state';

interface Act {
  matterId: Id;
  voiceId: Id;
  subject?: string;
  /** The address the page gives. */
  to?: string;
  picture: boolean;
  mood: number;
}
declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** One person does what they decided to do. */
    'watch.act': Act;
    /** It has gone round far enough for the newsrooms to hear of it. */
    'watch.news': { matterId: Id; title: string; facts: string; importance: number; url: string };
  }
}

export const carry = ({ at, ...act }: Act & { at: Ms }): void =>
  void schedule('watch.act', act, { at, key: `watch.act:${act.voiceId}` });

/** The case in one factual sentence, for whoever has to remember it. */
export function gist(matter: Matter): string {
  const said = saidById(matter.saidIds[0] ?? '');
  const change = changeById(matter.changeId ?? '');
  const day = (at: Ms): string => inHomeTime(at, { month: 'long', day: 'numeric' });
  const who =
    matter.by === PLAYER ? `${playerName()} (${matter.name})` : `${matter.name}, run by ${playerName()},`;
  const [part] = change?.parts ?? [];
  if (said?.state === 'broken' || said?.dueAt)
    return `${who} did not keep the promise "${oneLine(said.words)}" of ${day(said.at)} (${said.where})${part?.now ? `: since ${day(change!.at)} it says "${oneLine(part.now)}"` : ''}.`;
  if (part)
    return `${who} changed ${change!.where} on ${day(change!.at)}: ${oneLine(part.what)}${part.was ? ` Before it said "${oneLine(part.was)}".` : ''}`;
  return `${who}: ${matter.title}.`;
}

async function act({ matterId, voiceId, subject, to, picture, mood }: Act, at: Ms): Promise<void> {
  const matter = matterById(matterId);
  const voice = matter?.voices.find(({ id }) => id === voiceId);
  const actor = voice && getActor(voice.actorId);
  if (!matter || !voice || !actor || voice.postId || voice.threadId) return;
  const ours = isOurs(matter.by);
  const fact = gist(matter);
  const change = changeById(matter.changeId ?? '');
  const edit = (more: Partial<typeof voice>): void =>
    editMatter(matterId, (m) => {
      const mine = m.voices.find(({ id }) => id === voiceId);
      if (mine) Object.assign(mine, more);
    });
  switch (voice.how) {
    case 'post': {
      const image = picture && change ? sideBySide(change) : undefined;
      const post = tryService('social')?.postAs({
        actorId: actor.id,
        text: voice.text.slice(0, 900),
        media: image && [image],
        at,
        importance: 0.3 + 0.4 * (change?.stakes ?? 0.3)
      });
      if (post) edit({ postId: post.id });
      break;
    }
    case 'mail': {
      const box = playerEmail();
      const mail = deliverEmail({
        from: { name: actor.name, email: actor.handles.email ?? 'someone@gmail.com' },
        ...(to && box && { to: { name: box.name, email: to } }),
        subject: subject || matter.title,
        text: voice.text,
        actorId: actor.id,
        provenance: 'fictional',
        at
      });
      if (mail) edit({ threadId: mail.threadId });
      break;
    }
    case 'office':
      if (ours) tryService('law')?.complain({ byId: actor.id, about: `${voice.text} (${fact})` });
      break;
    case 'deed':
      // What follows from it is for the referee to say.
      if (brainAvailable('ambient'))
        await enact(actor.id, voice.text, { because: fact, lane: 'ambient', at });
      return;
    case 'support':
  }
  if (!ours) return;
  // Whoever is wronged and could go to court over it is found by the law through this line.
  record({
    text: `${actor.name} holds this against ${nameOf(matter.by)}: ${fact}${voice.wantsCents ? ` ${actor.name} wants ${usd(voice.wantsCents)} back.` : ''}`,
    who: [actor.id],
    public: voice.how === 'post',
    weight: 0.3,
    at,
    key: `watch:${matterId}:${actor.id}`
  });
  noteAbout(
    actor.id,
    `${{ post: 'Wrote on X', mail: 'Wrote to them', support: 'Wrote to their support', office: 'Complained to the authorities', deed: '' }[voice.how]} about this: ${fact}${voice.left ? ' Has stopped using it.' : ''}`,
    mood,
    4,
    at
  );
}

export function startActs(): Unsubscribe[] {
  return [
    onTask('watch.act', async (payload, task) => {
      try {
        await act(payload, task.at);
      } catch (error) {
        return laterOn(error, waitedFor(task));
      }
    }),
    onTask('watch.news', ({ matterId, title, facts, importance, url }, task) => {
      const matter = matterById(matterId);
      if (!matter || matter.headlineId) return;
      const ours = isOurs(matter.by);
      // Put right and settled before anybody wrote about it: no story.
      if (matter.voices.length && matter.voices.every(({ settledAt }) => settledAt)) return;
      const answer = matter.answers.at(-1);
      const headline = publishHeadline({
        title,
        facts: `${facts}${ours ? ` ${gist(matter)}` : ''}${answer ? ` Response so far: ${answer.text}` : ''}`,
        kind: matter.outageId ? 'outage' : 'controversy',
        about: ours ? 'player' : 'rival',
        ...(matter.by !== PLAYER && getActor(matter.by) && { actorId: matter.by }),
        importance,
        ...(/^https?:/.test(url) && { url }),
        tags: ['website', 'promise'],
        at: task.at
      });
      editMatter(matterId, (m) => void (m.headlineId = headline.id));
    })
  ];
}

/** The player paid somebody back: from their own account, for this. */
export function paidBack(matterId: Id, voiceId: Id, cents: number, at: Ms): void {
  const matter = matterById(matterId);
  const voice = matter?.voices.find(({ id }) => id === voiceId);
  if (!matter || !voice) return;
  editMatter(matterId, (m) => {
    for (const one of m.voices)
      if (one.actorId === voice.actorId) one.paidCents = (one.paidCents ?? 0) + cents;
    m.answers.push({ at, text: `paid ${voice.name} ${usd(cents)} back`, where: 'privately' });
  });
  noteAbout(
    voice.actorId,
    `Got ${usd(cents)} back from ${playerName()} over "${matter.title}".`,
    cents >= (voice.wantsCents ?? 0) ? 25 : 8,
    3,
    at
  );
  record({
    text: `${playerName()} paid ${voice.name} ${usd(cents)} back over "${matter.title}".`,
    who: [voice.actorId],
    weight: 0.3,
    mine: true,
    at
  });
  cancelTask(`watch.again:${matterId}`);
  schedule('watch.again', { matterId, why: 'answer' }, { in: 40 * MINUTE, key: `watch.again:${matterId}` });
}
