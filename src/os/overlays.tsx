import { closeSheet, osUi } from './api';

/** System toasts and sheets, above whatever app is in front. */
export function SystemOverlays(): React.JSX.Element {
  const { toasts, sheets } = osUi.use((s) => ({ toasts: s.toasts, sheets: s.sheets }));
  return (
    <>
      {sheets.map((sheet) => (
        <div
          key={sheet.id}
          className='absolute inset-0 z-[70] flex flex-col justify-end bg-black/50'
          onClick={(e) => e.target === e.currentTarget && closeSheet(sheet.id)}
        >
          <div
            role='dialog'
            className='max-h-[90%] overflow-y-auto rounded-t-3xl bg-white font-google text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100'
          >
            {sheet.render((value) => closeSheet(sheet.id, value))}
          </div>
        </div>
      ))}
      <div className='pointer-events-none absolute inset-x-0 bottom-20 z-[80] flex flex-col items-center gap-2 px-6'>
        {toasts.map(({ id, text, action }) => (
          <div
            key={id}
            role='status'
            className='pointer-events-auto flex items-center gap-4 rounded-full bg-neutral-800 px-5 py-3 font-google text-sm text-white shadow-lg'
          >
            {text}
            {action && (
              <button className='font-medium text-blue-300' onClick={action.run}>
                {action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
