import { useState } from 'react';
import cn from 'clsx';
import { newId } from '@/kernel/ids';
import { clock } from '@/kernel/clock';
import { playerName } from '@/world/player';
import { timeAgo } from '@/ui/format';
import { giveOrder } from '../../engine/talk';
import { edit } from '../../engine/state';
import { Area, Badge, Block, Button, Empty, Field, Modal, Page, QUIET, Row, useConsole } from '../kit';
import type { RoadmapItem } from '../../engine/state';

const COLUMNS: { id: string; title: string; stages: RoadmapItem['stage'][]; empty: string }[] = [
  { id: 'requested', title: 'Asked for', stages: ['requested'], empty: 'No open wishes.' },
  {
    id: 'building',
    title: 'Planned and in work',
    stages: ['planned', 'building'],
    empty: 'Nothing is in work.'
  },
  { id: 'shipped', title: 'Released', stages: ['shipped'], empty: 'Nothing was released since you came.' }
];

function Item({ item }: { item: RoadmapItem }): React.JSX.Element {
  const { firm, go } = useConsole();
  return (
    <Row className='flex-col items-stretch gap-1 py-2.5'>
      <span className='flex items-start gap-2'>
        <span className='min-w-0 flex-1 font-medium'>{item.title}</span>
        {item.stage === 'planned' && <Badge>Planned</Badge>}
        {item.stage === 'building' && <Badge tone='accent'>In work</Badge>}
      </span>
      {item.detail && <span className='line-clamp-4 leading-[1.45]'>{item.detail}</span>}
      <span className={cn('flex items-center gap-2 text-[12px]', QUIET)}>
        <span className='min-w-0 flex-1 truncate'>
          {item.from} · {timeAgo(item.shippedAt ?? item.at, { style: 'long' })}
        </span>
        {item.threadId ? (
          <Button look='ghost' onClick={() => go(`/requests/${item.threadId}`)}>
            Open
          </Button>
        ) : (
          item.stage === 'requested' && (
            <>
              <Button
                look='ghost'
                onClick={() =>
                  edit(firm.id, (f) => {
                    const i = f.roadmap.find(({ id }) => id === item.id);
                    if (i) i.stage = 'dropped';
                  })
                }
              >
                No
              </Button>
              <Button
                look='ghost'
                onClick={() => {
                  const t = giveOrder(firm.id, `Build this: ${item.title}. ${item.detail}`, {
                    roadmapId: item.id,
                    title: item.title
                  });
                  if (t) go(`/requests/${t.id}`);
                }}
              >
                Plan it
              </Button>
            </>
          )
        )}
      </span>
    </Row>
  );
}

export function Roadmap(): React.JSX.Element {
  const { firm, go } = useConsole();
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const save = (plan: boolean): void => {
    const id = newId('item');
    edit(
      firm.id,
      (f) =>
        void f.roadmap.unshift({
          id,
          title: title.trim(),
          detail: detail.trim(),
          from: playerName(),
          at: clock.now(),
          stage: 'requested'
        })
    );
    const thread =
      plan &&
      giveOrder(firm.id, `Build this: ${title.trim()}. ${detail.trim()}`, {
        roadmapId: id,
        title: title.trim()
      });
    setAdding(false);
    setTitle('');
    setDetail('');
    if (thread) go(`/requests/${thread.id}`);
  };
  return (
    <Page
      wide
      title='Roadmap'
      sub='What customers and staff ask for, what is being built and what came out.'
      actions={
        <Button look='main' onClick={() => setAdding(true)}>
          Add an idea
        </Button>
      }
    >
      <div className='grid items-start gap-4 @3xl/console:grid-cols-3'>
        {COLUMNS.map((column) => {
          const items = firm.roadmap.filter(({ stage }) => column.stages.includes(stage));
          return (
            <Block
              key={column.id}
              title={column.title}
              aside={<span className={QUIET}>{items.length}</span>}
              flush
            >
              {items.map((item) => (
                <Item key={item.id} item={item} />
              ))}
              {!items.length && <Empty>{column.empty}</Empty>}
            </Block>
          );
        })}
      </div>
      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title='An idea for the product'
        footer={
          <>
            <Button disabled={!title.trim()} onClick={() => save(false)}>
              Put on the list
            </Button>
            <Button look='main' disabled={!title.trim()} onClick={() => save(true)}>
              Have it planned
            </Button>
          </>
        }
      >
        <Field label='What' value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        <Area
          label='Why, and what it should do'
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
          rows={5}
        />
      </Modal>
    </Page>
  );
}
