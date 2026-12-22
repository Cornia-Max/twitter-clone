/** Comments and reactions under an update. The box itself is served by the site's own host, see ../../talk. */
export const COMMENTS = `'use client';
import { useEffect, useRef } from 'react';

/** Comments and reactions. Give every update a thread of its own: <Comments thread="launch-day" title="Launch day" /> */
export function Comments({ thread, title }: { thread: string; title?: string }) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const script = document.createElement('script');
    script.src = '/_comments/box.js';
    place.current?.after(script);
    return () => script.remove();
  }, [thread]);
  return <div ref={place} key={thread} data-comments={thread} data-about={title} />;
}
`;
