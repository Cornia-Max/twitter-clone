import { newId } from '@/kernel/ids';
import { hash } from '@/kernel/rng';
import { deliverEmail } from '@/world/comms';
import { fileNameOf, paperOf } from './paper/forms';
import { inline } from './paper/layout';
import { pdfOf, pdfUrl } from './paper/pdf';
import { isPublic } from './docket';
import { courtOf } from './state';
import type { Email, EmailAddress, EmailAttachment } from '@/contracts/comms';
import type { Id, Ms } from '@/contracts/common';
import type { CaseEntry, LegalCase } from '@/contracts/law';
import type { PaperLayout } from './paper/layout';

/* Everything the law sends to the player: letters that look like letters, with the paper itself attached. */

const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

/** The small Markdown of legal papers as mail HTML. */
export function htmlOf(markdown: string): string {
  const run = (value: string): string =>
    inline(value)
      .map(({ text, font }) => {
        const safe = escape(text);
        return font === 'b' ? `<b>${safe}</b>` : font === 'i' ? `<i>${safe}</i>` : safe;
      })
      .join('');
  return markdown
    .split(/\n\s*\n/)
    .map((chunk) => {
      const lines = chunk.split('\n').filter((line) => line.trim());
      if (!lines.length) return '';
      const heading = /^\s*#{1,6}\s+(.+)$/.exec(lines[0]);
      if (heading)
        return `<p style="margin:16px 0 8px"><b>${run(heading[1])}</b></p>${lines.length > 1 ? htmlOf(lines.slice(1).join('\n')) : ''}`;
      const item = /^\s*(?:\d{1,3}[.)]|[-*•])\s+/;
      if (lines.every((line) => item.test(line))) {
        const tag = /^\s*\d/.test(lines[0]) ? 'ol' : 'ul';
        return `<${tag} style="margin:0 0 12px;padding-left:24px">${lines.map((line) => `<li style="margin:4px 0">${run(line.replace(item, ''))}</li>`).join('')}</${tag}>`;
      }
      return `<p style="margin:0 0 12px">${lines.map(run).join('<br>')}</p>`;
    })
    .join('');
}

export const attach = (layout: PaperLayout, name: string): EmailAttachment => ({
  id: newId('att'),
  name,
  mime: 'application/pdf',
  sizeBytes: pdfOf(layout).length,
  url: pdfUrl(layout)
});

export const attachEntry = (file: LegalCase, entry: CaseEntry): EmailAttachment =>
  attach(paperOf(file, entry), fileNameOf(file, entry));

/** Mail programs start a new conversation with every new subject, so a judgment is not found under an old notice. */
const threadOf = ({ id }: LegalCase, address: string, subject: string): Id =>
  `law:${id}:${address}:${hash(subject).toString(36)}`;

/** A letter from a lawyer, a party or an authority. */
export function postLetter(
  file: LegalCase,
  entry: CaseEntry,
  input: { from: EmailAddress; actorId?: Id; letterhead: string[]; body?: string; with?: CaseEntry[]; at: Ms }
): Email | null {
  const [firm, ...rest] = input.letterhead;
  const text = input.body ?? entry.text ?? '';
  // An authority's file is named after the authority and the matter: both stand in the letter already.
  const matter =
    file.track === 'authority' ? file.docket : [file.title, file.docket].filter(Boolean).join(', ');
  const subject = `${entry.title} (${matter})`;
  return deliverEmail({
    from: input.from,
    actorId: input.actorId,
    subject,
    text,
    html: `<div style="font-family:Georgia,'Times New Roman',serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:640px">
<div style="text-align:center;border-bottom:1px solid #1a1a1a;padding-bottom:10px;margin-bottom:20px"><div style="font-size:19px;letter-spacing:1.5px;font-variant:small-caps">${escape(firm ?? '')}</div>${rest.map((line) => `<div style="font-size:12px;color:#555">${escape(line)}</div>`).join('')}</div>
${htmlOf(text)}</div>`,
    attachments: [entry, ...(input.with ?? [])].map((item) => attachEntry(file, item)),
    category: 'primary',
    important: true,
    provenance: 'simulated',
    threadId: threadOf(file, input.from.email, subject),
    at: input.at
  });
}

const stampTime = (at: Ms): string =>
  new Date(at).toLocaleString('en-US', {
    month: 'numeric',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });

/** Tells the player that something was filed or decided, in the way that court does it. */
export function postNotice(file: LegalCase, entry: CaseEntry, at: Ms, note?: string): Email | null {
  const court = courtOf(file);
  if (court.system === 'ecf' && file.host && entry.number) {
    const short = court.host?.split('.')[1] ?? 'ecf';
    const number = `${file.docket.split(' ').pop()}${file.judge ? `-${file.judge.initials}` : ''}`;
    const link = `https://${file.host}/doc1/${file.id}/${entry.number}`;
    const filer = entry.by === 'court' ? '' : file[entry.by].name;
    const rows = [
      ['Case Name:', file.title],
      ['Case Number:', number],
      ['Filer:', filer],
      ['Document Number:', String(entry.number)]
    ];
    const district = court.division
      .replace(/^(\w+) District of (.+)$/, '$2 $1 District')
      .replace(/^District of (.+)$/, 'District of $1');
    const docketText = docketLine(file, entry);
    return deliverEmail({
      from: {
        name: `ECF-${short.toUpperCase()}@${short}.uscourts.gov`,
        email: `ECF-${short.toUpperCase()}@${short}.uscourts.gov`
      },
      subject: `Activity in Case ${number} ${file.title} ${entry.title}`,
      text: `This is an automatic e-mail message generated by the CM/ECF system. Please DO NOT RESPOND to this e-mail because the mail box is unattended.\n\nU.S. District Court\n${district}\n\nNotice of Electronic Filing\n\nThe following transaction was entered on ${stampTime(at)} and filed on ${new Date(at).toLocaleDateString('en-US')}\n${rows.map(([k, v]) => `${k} ${v}`).join('\n')}\n\nDocket Text:\n${docketText}${note ? `\n\n${note}` : ''}\n\n${link}`,
      html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#000">
<p><b>This is an automatic e-mail message generated by the CM/ECF system. Please DO NOT RESPOND to this e-mail because the mail box is unattended.</b><br><b>***NOTE TO PUBLIC ACCESS USERS***</b> Judicial Conference of the United States policy permits attorneys of record and parties in a case (including pro se litigants) to receive one free electronic copy of all documents filed electronically, if receipt is required by law or directed by the filer. PACER access fees apply to all other users.</p>
<p style="text-align:center"><b>U.S. District Court</b></p><p style="text-align:center"><b>${escape(district)}</b></p><p style="text-align:center"><b>Notice of Electronic Filing</b></p>
<p>The following transaction was entered on ${escape(stampTime(at))} and filed on ${new Date(at).toLocaleDateString('en-US')}</p>
<table style="font-size:14px">${rows.map(([k, v]) => `<tr><td style="padding-right:12px"><b>${k}</b></td><td>${k === 'Document Number:' ? `<a href="${link}">${escape(v)}</a>` : escape(v)}</td></tr>`).join('')}</table>
<p><b>Docket Text:</b><br><b style="color:#0000ff">${escape(docketText)}</b></p>${note ? `<p>${escape(note)}</p>` : ''}</div>`,
      attachments: [attachEntry(file, entry)],
      category: 'updates',
      important: entry.by === 'court',
      provenance: 'simulated',
      threadId: threadOf(file, 'ecf', entry.title),
      at
    });
  }
  const address = {
    name: `${court.name}${court.division && file.track !== 'authority' ? `, ${court.division}` : ''}`,
    email: court.registry
  };
  const link = isPublic(file) && file.host ? `https://${file.host}/case/${file.id}` : '';
  const body = [
    `**${file.track === 'authority' ? `${file.cause[0].toUpperCase()}${file.cause.slice(1)}` : file.title}**`,
    file.docket &&
      `${file.track === 'authority' ? 'Our reference' : court.country === 'US' || file.kind === 'criminal' ? 'Case number' : 'Claim number'}: ${file.docket}`,
    `${entry.title}, ${new Date(entry.at).toLocaleDateString('en-GB', { dateStyle: 'long' })}. The document is attached.`,
    note,
    link && `The record of the case: ${link}`
  ]
    .filter(Boolean)
    .join('\n\n');
  return deliverEmail({
    from: address,
    subject: `${file.docket ? `${file.docket}: ` : ''}${entry.title}`,
    text: body.replace(/\*\*/g, ''),
    html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#0b0c0c;max-width:640px"><p style="font-size:17px;border-bottom:3px solid #0b0c0c;padding-bottom:8px"><b>${escape(address.name)}</b></p>${htmlOf(body)}</div>`,
    attachments: [attachEntry(file, entry)],
    // Nobody should find out under "Updates" that a judge waits for them.
    category: file.kind === 'criminal' ? 'primary' : 'updates',
    important: true,
    provenance: 'simulated',
    threadId: threadOf(file, address.email, entry.title),
    at
  });
}

/** How the clerk writes an event into the docket. */
export function docketLine(file: LegalCase, entry: CaseEntry): string {
  const by = entry.by === 'court' ? '' : ` by ${file[entry.by].name}`;
  const tail = ` (Entered: ${new Date(entry.at).toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' })})`;
  const exhibits = entry.exhibits?.length
    ? ` (Attachments: ${entry.exhibits.map((name, i) => `# ${i + 1} ${name}`).join(', ')})`
    : '';
  switch (entry.kind) {
    case 'complaint':
      return `COMPLAINT against ${file.defendant.name}. Filed${by}.${exhibits}${tail}`;
    case 'summons':
      return `Summons Issued as to ${file.defendant.name}.${tail}`;
    case 'service':
      return `SUMMONS Returned Executed${by}. ${file.defendant.name} served.${tail}`;
    case 'answer':
      return `ANSWER to Complaint${by}.${exhibits}${tail}`;
    case 'motion':
      return `${entry.title.toUpperCase()}${/^motion/i.test(entry.title) ? '' : ' (MOTION)'} filed${by}.${exhibits}${tail}`;
    case 'order':
      return `ORDER${file.judge ? ` by Judge ${file.judge.name}` : ''}: ${entry.title}.${tail}`;
    case 'minutes':
      return `Minute Entry for proceedings held before Judge ${file.judge?.name ?? ''}: ${entry.title}.${tail}`;
    case 'judgment':
      return `JUDGMENT${file.judge ? ` by Judge ${file.judge.name}` : ''}. ${entry.title}.${tail}`;
    case 'appeal':
      return `NOTICE OF APPEAL to the ${courtOf(file).appeal}${by}.${tail}`;
    default:
      return `${entry.title}${by}.${exhibits}${tail}`;
  }
}
