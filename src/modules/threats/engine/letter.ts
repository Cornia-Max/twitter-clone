/** 'From: …\nSubject: …\n\nbody', in whatever shape it arrives. */
export function readLetter(text = ''): { from?: string; subject: string; body: string } | null {
  let rest = text.replace(/\\n/g, '\n').trim();
  const take = (label: string): string | undefined => {
    const match = new RegExp(`^${label}\\s*:\\s*(.+?)\\s*(?:\\n|$)`, 'i').exec(rest);
    if (match) rest = rest.slice(match[0].length).trimStart();
    return match?.[1].replace(/^["'<]+|["'>]+$/g, '').trim();
  };
  const from = take('from');
  const subject = take('subject');
  if (!subject || !rest) return null;
  return {
    from:
      from
        ?.replace(/<[^>]*>?/g, '')
        .trim()
        .slice(0, 60) || undefined,
    subject: subject.slice(0, 120),
    body: rest.slice(0, 2400)
  };
}
