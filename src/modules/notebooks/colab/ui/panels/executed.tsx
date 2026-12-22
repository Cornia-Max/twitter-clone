import { CodeBlock } from '@/ui/code-block';
import { timeOfDay } from '@/ui/format';
import { useKernel, useNotebook } from '../context';
import { Note, PanelTitle, Pill } from '../parts';

/** Everything that ran in this session, whatever became of the cell since. */
export function ExecutedPanel(): React.JSX.Element {
  const { view, theme } = useNotebook();
  const executed = useKernel((s) => s.executed);
  return (
    <>
      <PanelTitle onClose={() => view.set({ right: null })}>Executed code history</PanelTitle>
      <div className='min-h-0 flex-1 overflow-y-auto px-5 pb-6'>
        {!executed.length && <Note>Nothing has been executed in this session.</Note>}
        {[...executed].reverse().map((item, i) => (
          <div key={executed.length - i} className='mb-3'>
            <div className='flex items-center justify-between text-xs text-(--c-quiet)'>
              <span>
                [{item.count ?? ' '}] {timeOfDay(item.at)}
              </span>
              <Pill
                tone='text'
                className='h-7 text-xs'
                onClick={() => view.add('code', 'below', item.source)}
              >
                Insert
              </Pill>
            </div>
            <CodeBlock
              code={item.source}
              language='python'
              theme={theme}
              className='max-h-60 overflow-auto text-xs'
            />
          </div>
        ))}
      </div>
    </>
  );
}
