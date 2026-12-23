import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { cleanSvg } from '@/ui/safe-svg';
import type { Lane } from '@/brain';

export interface SketchOrder {
  key: string;
  what: string;
}

const PER_CALL = 7;
const queue = new Map<string, Promise<void>>();

/**
 * Has Claude draw several small pictures in one call, cheap enough for a list of search results. Whoever asks for the same
 * key twice waits for the same drawing. `done` gets each clean SVG.
 */
export async function sketch(
  orders: SketchOrder[],
  {
    system,
    task,
    lane = 'live',
    done
  }: { system: string; task: string; lane?: Lane; done: (key: string, svg: string) => void }
): Promise<void> {
  const open = orders.filter(({ key }) => !queue.has(`${task}:${key}`));
  const groups = Array.from({ length: Math.ceil(open.length / PER_CALL) }, (_, i) =>
    open.slice(i * PER_CALL, (i + 1) * PER_CALL)
  );
  for (const group of groups) {
    const work = paint(group);
    for (const { key } of group) queue.set(`${task}:${key}`, work);
    void work.finally(() => group.forEach(({ key }) => queue.delete(`${task}:${key}`)));
  }
  await Promise.all(orders.map(({ key }) => queue.get(`${task}:${key}`)));

  async function paint(group: SketchOrder[]): Promise<void> {
    if (!brainAvailable(lane)) return;
    const refs = group.map((_, i) => `d${i + 1}`);
    try {
      const { drawings } = await brain.json({
        task,
        uninformed: true,
        lane,
        system,
        prompt: group.map(({ what }, i) => `<${refs[i]}>${oneLine(what)}</${refs[i]}>`).join('\n'),
        schema: z.object({
          drawings: z
            .array(z.object({ ref: z.enum(refs as [string, ...string[]]), svg: z.string() }))
            .describe('one for each')
        }),
        maxTokens: 9000
      });
      for (const { ref, svg } of drawings) {
        const clean = cleanSvg(svg);
        const order = group[refs.indexOf(ref)];
        if (clean && order) done(order.key, clean);
      }
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
    }
  }
}
