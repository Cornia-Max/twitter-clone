import { memo, useMemo } from 'react';
import { useOpenLink, XLink } from './link';
import { parseText } from '../core/entities';
import { to } from '../core/routes';

const LINK = 'text-(--x-accent) hover:underline';

/** Text with its mentions, hashtags, cashtags and links alive. */
export const PostText = memo(function PostText({ text }: { text: string }): React.JSX.Element {
  const parts = useMemo(() => parseText(text), [text]);
  const open = useOpenLink();
  return (
    <>
      {parts.map((part, i) => {
        if (part.kind === 'text') return <span key={i}>{part.text}</span>;
        if (part.kind === 'mention')
          return (
            <XLink key={i} path={to.profile(part.handle)} className={LINK}>
              {part.text}
            </XLink>
          );
        if (part.kind === 'tag')
          return (
            <XLink key={i} path={to.search(part.text)} className={LINK}>
              {part.text}
            </XLink>
          );
        return (
          <a
            key={i}
            href={part.url}
            title={part.url}
            className={LINK}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              open(part.url);
            }}
          >
            {part.text}
          </a>
        );
      })}
    </>
  );
});
