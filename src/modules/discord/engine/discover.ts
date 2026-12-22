import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { hash } from '@/kernel/rng';
import { worldBrief } from '@/world/brief';
import { found, publicServers } from './catalogue';
import type { PublicServer } from './catalogue';

const CATEGORIES = ['Science & Tech', 'Entertainment', 'Education', 'Gaming', 'Local'] as const;

const SYSTEM = `You invent public Discord communities that somebody searching Server Discovery would find. They are fictional, but exactly the kind that exists: specific names people would really pick, an honest size, their own culture and channel structure.
Never use the name of a real server, company, product or person as the name of a community, and never claim to be official.
name: up to 28 characters. description: one or two sentences, as the owners would write it. vibe: for the people who play its members: who is there, how they talk, what they argue about, what newcomers get wrong. regulars: 4 to 8 lower-case words that describe jobs or interests of its members. news: a short web search query for news they would discuss.
rules: 3 to 6 in the owners' own words. channels: 5 to 9 text channels in 2 or 3 groups, plus 1 or 2 voice channels, named as such servers name them.
icon: the inner markup of an 80 by 80 SVG drawn in white strokes (stroke width is already set to 4.5): two to five simple shapes that make one clear symbol. Only path, circle, rect, line, polyline, polygon and ellipse with geometry attributes. background: a hex colour that fits the community.`;

const Found = z.object({
  servers: z
    .array(
      z.object({
        name: z.string(),
        description: z.string(),
        category: z.enum(CATEGORIES),
        tags: z.array(z.string()).describe('2 to 4'),
        members: z.number().describe('200 to 80000, most are small'),
        vibe: z.string(),
        regulars: z.array(z.string()),
        news: z.string(),
        rules: z.array(z.string()),
        groups: z.array(
          z.object({
            name: z.string(),
            channels: z.array(
              z.object({ name: z.string(), topic: z.string().nullable(), voice: z.boolean() })
            )
          })
        ),
        background: z.string(),
        icon: z.string()
      })
    )
    .describe('3 to 5 different communities')
});

/** Keeps shapes and their geometry, drops everything else the model may have added. */
export function safeShapes(markup: string): string {
  const shapes = [
    ...markup.matchAll(/<(path|circle|rect|line|polyline|polygon|ellipse)\b([^>]*?)\/?>/gi)
  ].map(([, tag, attributes]) => {
    const kept = [
      ...attributes.matchAll(
        /\b(d|cx|cy|r|rx|ry|x|y|x1|y1|x2|y2|width|height|points|transform)="([\w\s.,()+-]*)"/gi
      )
    ];
    return `<${tag.toLowerCase()} ${kept.map(([whole]) => whole).join(' ')}/>`;
  });
  return shapes.slice(0, 8).join('');
}

/** Communities for a search nobody thought of. They stay in the directory from then on. */
export async function discover(query: string): Promise<{ ok: true } | { ok: false; problem: string }> {
  try {
    const { servers } = await brain.json({
      task: 'discord.discover',
      lane: 'live',
      system: SYSTEM,
      maxTokens: 5000,
      prompt: `${worldBrief({ news: 0 })}\n<already_listed>\n${publicServers()
        .map(({ name }) => name)
        .join('\n')}\n</already_listed>\n<search>\n${query.slice(0, 120)}\n</search>`,
      schema: Found
    });
    const taken = new Set(publicServers().map(({ name }) => name.toLowerCase()));
    const fresh = servers
      .filter(({ name }) => name.trim() && !taken.has(name.trim().toLowerCase()))
      .slice(0, 6)
      .map((server): PublicServer => {
        const slug =
          server.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '')
            .slice(0, 20) || 'server';
        const id = `found-${slug}-${(hash(server.name + query) % 9000) + 1000}`;
        return {
          id,
          name: server.name.trim().slice(0, 40),
          description: server.description.slice(0, 240),
          category: server.category,
          tags: [...server.tags.slice(0, 4), query.trim().toLowerCase()],
          vanity: `${slug}${(hash(id) % 90) + 10}`,
          base: Math.round(Math.min(80_000, Math.max(120, server.members))),
          growth: 0.2,
          icon: [
            /^#[0-9a-f]{6}$/i.test(server.background) ? server.background : '#4f5d75',
            safeShapes(server.icon)
          ],
          vibe: server.vibe.slice(0, 700),
          regulars:
            server.regulars
              .map((word) => word.toLowerCase().replace(/[^a-z0-9 -]/g, ''))
              .filter(Boolean)
              .join('|') || '.',
          news: { query: server.news.slice(0, 80) },
          rules: server.rules.slice(0, 8).map((rule) => rule.slice(0, 200)),
          groups: [
            { name: 'Info', channels: [{ name: 'rules', kind: 'rules', readOnly: true }] },
            ...server.groups.slice(0, 4).map((group) => ({
              name: group.name,
              channels: group.channels.slice(0, 9).map(({ name, topic, voice }) =>
                voice
                  ? { name, kind: 'voice' as const }
                  : {
                      name: name
                        .toLowerCase()
                        .replace(/[\s#]+/g, '-')
                        .slice(0, 40),
                      topic: topic ?? undefined
                    }
              )
            }))
          ]
        };
      });
    if (!fresh.length) return { ok: false, problem: 'empty' };
    found.set((s) => void (s.servers = [...s.servers, ...fresh].slice(-60)));
    return { ok: true };
  } catch (error) {
    return { ok: false, problem: error instanceof BrainError ? error.problem : 'error' };
  }
}

export function searchPublic(query: string, category?: string): PublicServer[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return publicServers().filter((entry) => {
    if (category && entry.category !== category) return false;
    const text = `${entry.name} ${entry.description} ${entry.tags.join(' ')}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
