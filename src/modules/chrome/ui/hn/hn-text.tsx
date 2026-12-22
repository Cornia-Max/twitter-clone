import { useMemo } from 'react';
import type { ReactNode } from 'react';

const TAGS = new Set(['P', 'I', 'EM', 'B', 'PRE', 'CODE', 'BR']);

function show(node: Node, key: number, onOpen: (url: string) => void): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (!(node instanceof Element)) return null;
  const inside = [...node.childNodes].map((child, i) => show(child, i, onOpen));
  if (node.tagName === 'A') {
    const href = node.getAttribute('href') ?? '';
    if (!/^https?:/i.test(href)) return inside;
    return (
      <a
        key={key}
        href={href}
        className='underline'
        onClick={(event) => {
          event.preventDefault();
          onOpen(href);
        }}
      >
        {inside}
      </a>
    );
  }
  if (!TAGS.has(node.tagName)) return inside;
  switch (node.tagName) {
    case 'P':
      return (
        <p key={key} className='mt-2'>
          {inside}
        </p>
      );
    case 'PRE':
      return (
        <pre key={key} className='my-2 overflow-x-auto font-mono text-[12px]'>
          {inside}
        </pre>
      );
    case 'BR':
      return <br key={key} />;
    case 'CODE':
      return <code key={key}>{inside}</code>;
    default:
      return <i key={key}>{inside}</i>;
  }
}

/** Text of a real comment. Its few tags are rebuilt one by one; nothing else of the HTML reaches the page. */
export function RealText({
  html,
  onOpen
}: {
  html: string;
  onOpen: (url: string) => void;
}): React.JSX.Element {
  const body = useMemo(() => new DOMParser().parseFromString(html, 'text/html').body, [html]);
  return <>{[...body.childNodes].map((node, i) => show(node, i, onOpen))}</>;
}

export const OwnText = ({
  text,
  onOpen
}: {
  text: string;
  onOpen: (url: string) => void;
}): React.JSX.Element => (
  <>
    {text.split(/\n{2,}/).map((paragraph, i) => (
      <p key={i} className={i ? 'mt-2' : undefined}>
        {paragraph.split(/(https?:\/\/[^\s)]+)/).map((part, n) =>
          n % 2 ? (
            <button key={n} className='underline' onClick={() => onOpen(part)}>
              {part}
            </button>
          ) : (
            part
          )
        )}
      </p>
    ))}
  </>
);
