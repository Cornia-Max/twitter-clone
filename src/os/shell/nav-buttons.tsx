import { goHome, openRecents, osUi, systemBack } from '../api';

/** Android's three-button marks. */
const MARKS = {
  back: <path d='M16.5 5.6v12.8c0 .8-.9 1.3-1.6.9L4.8 12.9a1 1 0 0 1 0-1.8l10.1-6.4c.7-.4 1.6.1 1.6.9z' />,
  home: <circle cx='12' cy='12' r='7.2' />,
  recents: <rect x='5.2' y='5.2' width='13.6' height='13.6' rx='2.6' />
};

export const NAV_ACTIONS = [
  { id: 'back', label: 'Back', run: systemBack },
  { id: 'home', label: 'Home', run: goHome },
  {
    id: 'recents',
    label: 'Recents',
    run: () => (osUi.get().recents ? osUi.set((s) => void (s.recents = false)) : openRecents())
  }
] as const;

export function NavMark({ id, size = 20 }: { id: keyof typeof MARKS; size?: number }): React.JSX.Element {
  return (
    <svg
      viewBox='0 0 24 24'
      width={size}
      height={size}
      aria-hidden
      fill={id === 'back' ? 'currentColor' : 'none'}
      stroke='currentColor'
      strokeWidth={id === 'back' ? 0 : 2.2}
    >
      {MARKS[id]}
    </svg>
  );
}

/** Keeps focus in the app, so Back can close the dialog or menu that has it. */
export const keepFocus = (event: React.MouseEvent): void => event.preventDefault();
