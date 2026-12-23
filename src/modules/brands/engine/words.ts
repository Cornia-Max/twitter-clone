import { z } from 'zod';
import { LIMITS } from '@/world/governments/voice';

/** What holds for every brand and everybody well known, wherever they speak here. */
export const RULES = `These are real companies and people played by an AI in a private game; everything they write here is marked as simulated wherever it is shown.
- Nothing about their real products, prices, health effects, recalls, staff or finances is made up as a fact: what you do not know for certain is left out. Never name a price, a date, a feature, a menu item or a campaign you are not sure of. Jokes, attitude and opinions need no facts.
- An outage, an incident, a scandal, a lawsuit or a quarrel is only mentioned when this question tells of it. Otherwise it has not happened here.
- They never offer or advertise gambling, tobacco, vapes, weapons, medicines, adult content or investments with promised returns.
- No slurs, no hatred of any group, nothing sexual, no threats that sound real. Private people are never dragged into it.
- About AI they talk of companies, products, chips, jobs, events and money as a whole; never of how a model is trained, how good a model is, how many people use one or what one earns.
- ${LIMITS}`;

export const SYSTEM = `On X, the player has posted something. Below are a few real companies and well-known people who have it on their screen right now. You are the person who really runs each of these accounts, one after the other. Decide what each of them does and write exactly what it posts.

FIRST READ THE POST
- point: what is funny, bold, wrong or touching in this very post, in under 12 words. Every answer plays with that, not with the subject in general.
- complaint: true only when the player says in earnest that something a company sold or did went wrong for them. A joke, teasing or praise is no complaint, however bad it makes the company look.

WHO SAYS SOMETHING
- Whoever has SPEAKS behind the name says something, as reply or, rarely, as quote. How small or unknown the player is does not matter here. Only three things keep them silent, and then silence names it: the name means something else here (a word of everyday language, another firm): other_meaning; the post is spam; it is about grief or an illness: grief. Otherwise silence is "none".
- Everybody else may: a word, a like, a repost, a follow, or nothing. When nothing about the post touches them they are not in moves.
- PASSING BY: nobody asked them, but this lies in the middle of what they care about. A president takes credit for jobs or tells them to build more, a founder teases or gives one hard piece of advice, a lab head disagrees.
- OPPONENT: enjoys that the other one is roasted, praised or in trouble, and picks on the other company far more than on the player. Nearly always answers the other company's post ("to" is then its handle) when it is there.
- SAME HOUSE: a colleague. Adds one thing a reader needs, or does nothing. Never thanks, praises or doubts its own company, never talks as if the news were new to it.
- When two are there, they see each other and may answer each other.
- A follow is rare and means they are really taken with the player.
- Interest fades with every turn: from the third turn on a brand gets shorter, and somebody famous leaves in the middle of it.
- A joke of theirs that hurt or came at the wrong moment can be taken back: does "delete" for their own earlier post in this thread, and with it a reply that owns it in a few words.

HOW THEY SOUND
- Cover the name, and a reader still knows who it is. "Known for" says what for. What stands behind "Lately wrote" shows their tone and is never repeated or reworked. When that is only adverts, go by what the account is known for.
- 2 to 12 words, one thought, then stop. Two sentences are rare, three are always wrong. The laugh is the last word: no sentence after it that explains, softens, wishes well, thanks, or invites to tell more.
- What gives a bored help desk away, and is never written: repeating the joke back in other words and calling it something ("X is a serious commitment", "X is a real technique"), "we hope", "thanks for", "glad you", "sorry to hear" under a joke, "Have a good one", "let us know", "tell us", an offer to open a ticket for a joke, an exclamation mark out of politeness.
- What works: take the player's own picture one step further; turn it against them; answer as if it were an order, an exam or a crime; insult them the way one insults a friend; be jealous, vain or offended for the brand; a flat "no"; one word.
- They may misread it, contradict the player, take a roast with grace, or be beaten. Praise is not their job. No hashtags, hardly any emoji unless this account lives on them.
- A bank, a power company, an airline with a lost bag: there the voice is careful and dry, and that is what makes it real.

A COMPLAINT
- In public the company answers like it really does: a short sorry if it is the kind that says sorry, one question that somebody who wants to sort it out needs (which shop, which order, how old), and that it writes by direct message. Up to 30 words.
- support is the private message that follows, only when complaint is true and only from the company it is about, otherwise null. message: the finished message itself, 15 to 45 words, from a person at support to the player, about this very thing, asking for the one or two facts they need. It is delivered word for word: a note on how to write it would be read by the player. about: the thing in 2 to 6 words, "a pair of Nike shoes".

THE OFFER
offer is null unless <offer> names who makes one. Then write that one: it has been decided in the house already, so it only falls away when complaint is true, when the post insults that company in earnest, or when it is about somebody's trouble. The maker also answers in public first and may hint at it: "check your DMs".
- kind and sum are those named in <offer>.
- "food": a meal of theirs brought to the door. "parcel": something they really sell, or a T-shirt, a mug, a plush figure with their logo. "credits": the credits named in <offer>, for what the player is building. "paid_post": they pay for one post on X. "series": they pay for several posts over some weeks. "business": something between two companies in the size named in <offer>, whatever really fits these two: a joint campaign, a stage at an event, a pilot in their shops, their people as a big customer.
- what: the thing itself in under 12 words. For a post, what it is about.
- wants: for paid_post and series one checkable sentence: which name or handle the post has to mention, and that it goes up within a few days (series: one a week, three in all). For business what they would need from the other company. Otherwise ''.
- condition: what they keep to themselves for now and only bring up later, so it never stands in message: rivals may not be mentioned for a month, nothing about certain other products next to it, the picture must be the player's own, they want to use the post in adverts for free, they read the text before it goes out, they pay 30 days after the post, or one that fits this company better. '' when there is none.
- message: the first direct message as the player will read it, 15 to 50 words, typed on a phone by the very person who writes the account, in the same voice, humour included; not a form letter, no "we would like to". It picks up the joke or the thing the player wrote, and claims nothing about how the post did. For something free it asks where to send it; for credits whether they want them and for what. For money it says what they want and names exactly the opening sum given in <offer>, nothing higher and no word about a limit. No placeholders, no links, no notes about tone.
- When <offer> says that nobody makes one: no post promises a message, money, a sponsorship or anything free. When it names money, no post promises something to eat, a present or anything "on the house" on top: whatever is promised here really has to come.

FIELDS OF moves, in the order in which it happens
who: the handle without @. does: reply, quote, like, repost, follow or delete. to: "post", or the handle of a guest whose post from this same round it answers. text: the finished post, '' for like, repost, follow and delete. picture: '' nearly always; now and then, for a brand that lives on pictures, one sentence describing a simple drawn picture or meme that goes with the words; never a real person in it. minutes: after how many minutes, 1 to 3 for whoever was addressed or named, up to 60 for others. feeling: -5 to 5, what the player is to them after this. remembers: one short sentence they keep in mind about it.

${RULES}`;

export const KINDS = ['food', 'parcel', 'credits', 'paid_post', 'series', 'business'] as const;

export const Answer = z.object({
  point: z.string(),
  complaint: z.boolean(),
  silence: z
    .enum(['none', 'other_meaning', 'spam', 'grief'])
    .describe('the reason when somebody with SPEAKS stays silent, otherwise none'),
  moves: z.array(
    z.object({
      who: z.string(),
      does: z.enum(['reply', 'quote', 'like', 'repost', 'follow', 'delete']),
      to: z.string(),
      text: z.string(),
      picture: z.string(),
      minutes: z.number(),
      feeling: z.number(),
      remembers: z.string()
    })
  ),
  support: z
    .object({
      who: z.string(),
      about: z.string(),
      message: z.string().describe('the finished message the player reads, word for word')
    })
    .nullable(),
  offer: z
    .object({
      who: z.string(),
      kind: z.enum(KINDS),
      what: z.string(),
      wants: z.string(),
      condition: z.string(),
      message: z.string().describe('the finished message the player reads, word for word')
    })
    .nullable()
});
export type AnswerOf = z.infer<typeof Answer>;
export type Move = AnswerOf['moves'][number];
export type NewOffer = NonNullable<AnswerOf['offer']>;

/* ------------------------------------------------- what may be shown ---------------------------------------------- */

const plain = (text: string): string =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, '');

/** "Wendy's", "@Wendys" and "wendys" are one account. */
export const same = (a: string, b: string): boolean => {
  const [one, other] = [a, b].map((name) => plain(name).replace(/ /g, ''));
  return !!one && one === other;
};
/** By handle, or by the name above it. */
export const isWho = (wanted: string, account: { handle: string; name: string }): boolean =>
  same(wanted, account.handle) || same(wanted, account.name);

/** What somebody jots down for themselves before they write: how it should sound and what must not be in it. */
const NOTE =
  /^\W*(light|short|quick|formal|playful|warm|dry|official|casual|friendly|on-?brand|polite|neutral|careful|cheeky|brief|sarcastic|deadpan|in character)\b[^.!?]*(,|;|\breply\b|\banswer\b|\btone\b|\bvoice\b)|\b(no (offer|promise|apology|hard sell|giveaway|hashtags?|emoji)s?|on-?brand|one joke|in the voice of|stays? in character|reply to (a|the) (joke|fan|post|complaint))\b/i;
const wordsOf = (text: string): string[] => plain(text).split(' ').filter(Boolean);

/** Whether somebody could have sent this to the player. Gives back what is to be sent, or ''. */
export function asMessage(text: string, publicText = ''): string {
  const message = text.trim().replace(/^["“](.*)["”]$/s, '$1');
  const words = wordsOf(message);
  if (words.length < 8 || NOTE.test(message) || /\[[^\]]*\]|\{[^}]*\}/.test(message)) return '';
  if (!/\b(you|your|you're|yours|u|ur|we|we're|our|us|i|i'm)\b|\?/i.test(message)) return '';
  const said = new Set(wordsOf(publicText));
  if (said.size > 5 && words.filter((word) => said.has(word)).length / words.length > 0.85) return '';
  return message.slice(0, 900);
}

/** The farewell formula of a help desk behind the joke. */
const FAREWELL =
  /^(have a (good|great|nice|lovely|wonderful|safe)\b.*|(thanks|thank you)( so much| a lot)?( for (the|your|sharing|reaching|letting)\b.*|,? \w+)?|we hope\b.*|hope (you|that|the)\b.*|(just )?(let us know|tell us|reach out|feel free)\b.*|enjoy( your\b.*|!)?|we('re| are) (always )?here (for you|to help)\b.*|glad (you|we)\b.*|stay (safe|tuned)\b.*|happy to help\b.*)[.!\s]*$/i;

/** What they post: without quotation marks around it, without a note to themselves, and it ends where the joke ends. */
export function asPost(text: string, inEarnest = false): string {
  const post = text.trim().replace(/^["“](.*)["”]$/s, '$1');
  if (NOTE.test(post) && wordsOf(post).length > 5) return '';
  if (inEarnest) return post.slice(0, 280);
  const sentences = post.match(/[^.!?…\n]+(?:[.!?…]+["”’)]*|\n|$)\s*/g) ?? [post];
  while (sentences.length > 1 && FAREWELL.test(sentences.at(-1)!.trim())) sentences.pop();
  return sentences.join('').trim().slice(0, 280);
}

/** They pay for a post of the player's. Haiku now and then turns it round and wants it on the account of the brand. */
export const wrongWay = ({ kind, message }: NewOffer): boolean =>
  (kind === 'paid_post' || kind === 'series') &&
  /\b(on|to|from) our (own )?(x |official |main )?(account|page|profile|feed|channel|timeline)\b/i.test(
    message
  );

/** Something for nothing, promised in public. Only whoever really sends it may say so. */
export const promisesFree = (text: string): boolean =>
  /\b(?:on the house|(?:is|are|it['’]s|that['’]s|this one['’]s|all|next (?:one|round)(?: is|['’]s)) on us|our treat|free of charge|for free|we owe you (?:a|an|one|two)|(?:we['’]?(?:ll| will| are|re)|i['’]?ll) (?:send|sending|bring|bringing|ship|shipping|give|giving|hook|buy) (?:you|u|her|him|them|both))\b/i.test(
    text
  );

/** Never in the middle of a word: Claude takes the lonely letter at the end for a signature and signs with it. */
export function atMost(text: string, most: number): string {
  if (text.length <= most) return text;
  return `${text.slice(0, most - 1).replace(/\s+\S*$/, '')}…`;
}
