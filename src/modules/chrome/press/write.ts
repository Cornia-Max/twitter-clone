import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, noteAbout } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { headlines } from '@/world/headlines';
import { findOrg, orgActor } from '@/world/orgs';
import { playerName } from '@/world/player';
import { discuss } from './comments';
import { askedFor, background, ranLately } from './desk';
import { outletActor, outletById } from './outlets';
import { inventedQuotes, without } from './quotes';
import { articleById, changeArticle, changeStory, press, storyById } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Article, Story } from './state';

const SYSTEM = `You write one piece for a newsroom, in its voice and for its readers, strictly from the material given.
- Every fact, number, name, date and link comes from <facts>, <background> or <answer>. What is not there, you do not know: say plainly that it is unknown, or leave it out. Never invent sources, analysts, documents, reactions, history or figures.
- Quotation marks only around words that stand in <answer> or <facts>, letter for letter. If the player answered, quote the part that matters (one to three quotations) and test it against the facts instead of repeating it. If they were asked and did not answer, say in half a sentence that they did not reply before publication. If they were not asked, do not mention it.
- title: how this newsroom would really head it. Concrete, no clickbait, no colon constructions.
- dek: one sentence under the title that adds something the title does not say.
- body: Markdown. Paragraphs of one to three sentences, the news in the first one. For an article at most two short subheadings (##), and only when it is long. A brief is one to three paragraphs without subheadings. No headline inside the body, no byline, no closing summary, no "it remains to be seen".
- tags: two to four plain topic words.
- post: how the newsroom announces it on X, under 200 characters, no hashtags, no link.
Judge the way the readers would: small things are small. Naming a weakness needs a reason from the facts.`;

const UPDATE = `You add to a story a newsroom already published. Write only the addition: one or two short paragraphs in the newsroom's voice with what is new, strictly from the material given. Quotation marks only around words that stand in the material, letter for letter. No greeting, no headline, no repetition of the old story.`;

const REAL = `You write a short, plain news item as an exercise for a game, for a real news organisation. Neutral agency style, no opinion, no humour, no imitation of particular writers. Use only what stands in the facts: nothing about the organisation itself, no sources, no quotations except words that stand in the facts or the answer letter for letter.`;

const slugOf = (title: string): string =>
  title
    .normalize('NFKD')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .split('-')
    .slice(0, 9)
    .join('-') || 'story';

export function addressOf(outlet: string, title: string, at: Ms): string {
  const ours = outletById(outlet);
  const slug = slugOf(title);
  const day = new Date(at);
  const month = String(day.getUTCMonth() + 1).padStart(2, '0');
  const base = {
    business: `${day.getUTCFullYear()}/${month}/${slug}`,
    tech: slug,
    ai: `p/${slug}`,
    local: `news/${slug}`,
    trade: `articles/${day.getUTCFullYear()}/${slug}`
  };
  const url = ours ? `https://${ours.domain}/${base[ours.id]}` : `https://${outlet}/mirrorworld/${slug}`;
  const taken = (candidate: string): boolean => press.get().articles.some((a) => a.url === candidate);
  for (let n = 2; ; n++) {
    if (!taken(url)) return url;
    if (!taken(`${url}-${n}`)) return `${url}-${n}`;
  }
}

export const disclaimer = (outlet: string): string =>
  `Simulated article, written by AI for this game. ${outlet} did not publish this.`;

const material = (story: Story): string => {
  const event = headlines.get().items.find(({ id }) => id === story.headlineId);
  return `<facts>
${oneLine(story.title)}
${oneLine(story.facts)}${event?.url ? `\nLink: ${event.url}` : ''}
</facts>
<background>
${background()}
</background>
${
  story.question
    ? `<asked>\n    ${oneLine(story.question)}\n</asked>\n<answer from='${oneLine(playerName())}'>\n    ${askedFor(story)}\n</answer>`
    : ''
}`;
};

async function write(id: Id, at: Ms): Promise<void | { retryIn: Ms }> {
  const story = storyById(id);
  if (!story || story.stage === 'spiked') return;
  if (story.stage === 'published' && !story.answers.length) return;
  if (at - story.startedAt > 6 * DAY) return changeStory(id, (s) => void (s.stage = 'spiked'));
  if (!brainAvailable('react')) return { retryIn: 30 * MINUTE };
  if (story.articleId || story.stage === 'published') return addition(story, at);

  const outlet = outletById(story.outlet);
  const org = outlet ? undefined : findOrg(story.outlet);
  const publisher = outlet ? outletActor(outlet) : org && orgActor(org);
  if (!publisher) return;
  const ran = ranLately(story.outlet, at);
  const sources = [story.facts, story.title, ...story.answers.map(({ text }) => text)];
  const prompt = `${worldBrief({ only: [], news: 0 })}
<newsroom>
${outlet ? `${outlet.name}. ${outlet.voice}` : `${publisher.name}.`}
Length: ${story.kind === 'brief' ? '60 to 130 words' : (outlet?.length ?? '200 to 300 words')}.
${ran.length ? `It ran lately: ${ran.map(({ title }) => oneLine(title)).join(' / ')}` : ''}
</newsroom>
<angle>${oneLine(story.angle)}</angle>
${material(story)}`;
  const schema = z.object({
    title: z.string(),
    dek: z.string(),
    body: z.string(),
    tags: z.array(z.string()),
    post: z.string()
  });
  const ask = (extra = ''): Promise<z.infer<typeof schema>> =>
    brain.json({
      task: 'press.write',
      lane: 'react',
      system: outlet ? SYSTEM : `${SYSTEM}\n${REAL}`,
      prompt: prompt + extra,
      schema,
      maxTokens: 2600
    });
  let piece = await ask();
  let made = inventedQuotes(piece.body, sources);
  if (made.length) {
    piece = await ask(
      `\nA first draft contained quotations nobody said: ${made.map((quote) => `"${oneLine(quote)}"`).join('; ')}. Write it without them.`
    );
    made = inventedQuotes(piece.body, sources);
  }
  const text = without(piece.body, made).trim();
  if (!text || !piece.title.trim()) return changeStory(id, (s) => void (s.stage = 'spiked'));

  const author = outlet && story.authorId ? getActor(story.authorId) : undefined;
  const event = headlines.get().items.find((one) => one.id === story.headlineId);
  const title = piece.title.trim().replace(/[.]$/, '');
  const article: Article = {
    id: newId('article'),
    kind: story.kind,
    url: addressOf(story.outlet, title, at),
    outlet: publisher.name,
    outletDomain: outlet?.domain ?? story.outlet,
    outletId: publisher.id,
    authorId: author?.id,
    title,
    dek: piece.dek.trim(),
    byline: author?.name ?? '',
    publishedAt: at,
    body: outlet ? text : `*${disclaimer(publisher.name)}*\n\n${text}`,
    heroUrl: event?.media?.find(({ kind }) => kind === 'image' || kind === 'svg')?.url,
    headlineId: story.headlineId,
    importance: story.importance,
    tags: piece.tags
      .map((tag) => tag.trim())
      .filter(Boolean)
      .slice(0, 4),
    provenance: outlet ? 'fictional' : 'simulated',
    comments: []
  };
  press.set((s) => void s.articles.unshift(article));
  changeStory(id, (s) => {
    s.stage = 'published';
    s.articleId = article.id;
  });
  bus.emit('press.published', article);
  if (author) noteAbout(author.id, `Published "${article.title}" about the player in ${article.outlet}.`);
  tryService('social')?.postAs({
    actorId: publisher.id,
    text: piece.post.trim() || title,
    url: article.url,
    card: {
      url: article.url,
      title,
      description: article.dek,
      imageUrl: article.heroUrl,
      domain: article.outletDomain
    },
    at,
    importance: story.importance
  });
  discuss(article, at);
}

/** New facts, or an answer that came too late, are added under the article. */
async function addition(story: Story, at: Ms): Promise<void> {
  const article = story.articleId ? articleById(story.articleId) : undefined;
  if (!article) return;
  const late = story.stage === 'published';
  const outlet = outletById(story.outlet);
  const { text } = await brain.json({
    task: 'press.update',
    lane: 'react',
    system: UPDATE,
    prompt: `<newsroom>\n${outlet ? `${outlet.name}. ${outlet.voice}` : article.outlet}\n</newsroom>
<published>\n${oneLine(article.title)}\n${oneLine(article.dek)}\n</published>
${material(story)}
${late ? 'The answer arrived after publication.' : `<angle>${oneLine(story.angle)}</angle>`}`,
    schema: z.object({ text: z.string() }),
    maxTokens: 700
  });
  const clean = without(
    text,
    inventedQuotes(text, [story.facts, story.title, ...story.answers.map((a) => a.text)])
  ).trim();
  if (clean) amend(article.id, 'update', clean, at);
  changeStory(story.id, (s) => void (s.stage = 'published'));
}

export function amend(
  articleId: Id,
  what: 'correction' | 'update',
  text: string,
  at: Ms
): Article | undefined {
  changeArticle(articleId, (article) => {
    const list = what === 'update' ? (article.updates ??= []) : (article.corrections ??= []);
    list.push({ at, text });
  });
  const article = articleById(articleId);
  if (article) bus.emit('press.changed', { article, what, text });
  return article;
}

export function openWritersRoom(): Unsubscribe {
  return onTask('chrome.press.write', async ({ storyId }, task) => {
    try {
      return await write(storyId, task.at);
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      if (error.problem === 'refused') return changeStory(storyId, (s) => void (s.stage = 'spiked'));
      return { retryIn: error.problem === 'budget' ? 2 * HOUR : 20 * MINUTE };
    }
  });
}
