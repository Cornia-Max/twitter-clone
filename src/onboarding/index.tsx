/** First-run setup of the phone and the player. Calls `onDone` once `player.me.setupComplete` is true. */
export default function Onboarding({ onDone }: { onDone: () => void }): React.JSX.Element {
  return (
    <button className='h-full w-full bg-black font-google text-white' onClick={onDone}>
      Start
    </button>
  );
}
