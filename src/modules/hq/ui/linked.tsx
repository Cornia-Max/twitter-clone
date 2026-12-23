import { openUrl } from '@/os/api';

const ADDRESS =
  /((?:https?:\/\/|(?:www\.)?(?:huggingface\.co|github\.com|x\.com|linkedin\.com|discord\.com|youtube\.com|play\.google\.com)\/)[^\s<>"“”]+)/g;

/** What somebody reports is there can be looked at with one tap. A long address wraps instead of widening the page. */
export function Linked({ text }: { text: string }): React.JSX.Element {
  return (
    <>
      {text.split(ADDRESS).map((part, i) => {
        if (i % 2 === 0) return part;
        const [, address = part, rest = ''] = /^(.*?)([.,;:!?)\]'…]*)$/.exec(part) ?? [];
        const cut = rest.startsWith('…');
        return cut ? (
          part
        ) : (
          <span key={i}>
            <button
              type='button'
              className='inline text-left break-all underline underline-offset-2'
              onClick={() => openUrl(address.startsWith('http') ? address : `https://${address}`)}
            >
              {address.replace(/^https?:\/\/(?:www\.)?/, '')}
            </button>
            {rest}
          </span>
        );
      })}
    </>
  );
}
