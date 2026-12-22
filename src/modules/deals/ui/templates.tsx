import { EllipsisVertical } from 'lucide-react';
import { deleteTemplate, saveDraft } from '../engine/outgoing';
import { deals } from '../engine/state';
import { Button, Empty, Menu, usDate } from './parts';
import type { Go } from './actions';

/** Documents the player saved to use again. */
export function Templates({ go }: { go: Go }): React.JSX.Element {
  const { templates } = deals.use((s) => ({ templates: s.templates }));
  const list = Object.values(templates).sort((a, b) => b.changedAt - a.changedAt);
  return (
    <div className='px-4 pt-6 @4xl:px-6 @4xl:pt-7'>
      <h1 className='text-[24px] leading-9 font-light text-[#130032] @4xl:text-[28px]'>My Templates</h1>
      <p className='mt-1 max-w-[640px] text-[14px] leading-[21px]'>
        Save an agreement as a template to send the same terms again to somebody else.
      </p>
      {list.length ? (
        <ul className='mt-5'>
          {list.map(({ id, name, text, changedAt }) => (
            <li key={id} className='flex min-h-[58px] items-center gap-3 border-t border-[#19182326] py-2'>
              <div className='min-w-0 flex-1'>
                <p className='truncate text-[14px] font-medium'>{name}</p>
                <p className='text-[12px] text-[#130032b3]'>Last updated {usDate(changedAt)}</p>
              </div>
              <Button
                small
                look='outline'
                onClick={() => go(`/send/${saveDraft({ name, text, subject: name })}`)}
              >
                Use
              </Button>
              <Menu
                items={[{ label: 'Delete', danger: true, onSelect: () => deleteTemplate(id) }]}
                trigger={
                  <button
                    type='button'
                    aria-label='More actions'
                    className='rounded p-1.5 hover:bg-[#13003214]'
                  >
                    <EllipsisVertical size={18} />
                  </button>
                }
              />
            </li>
          ))}
        </ul>
      ) : (
        <Empty title='You have no templates'>
          Open the menu of any agreement and choose Save as Template.
        </Empty>
      )}
    </div>
  );
}
