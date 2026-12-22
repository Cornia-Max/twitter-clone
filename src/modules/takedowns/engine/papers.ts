import { usd } from '@/world/money';
import { redact } from './statute';
import type { CounterForm, NoticeForm, TakedownCase } from '@/contracts/takedowns';

/* The papers of a case as they are filed, passed on and published. Forms ask the same questions in reality, too. */

const LUMEN_FAIR_USE = 'https://www.lumendatabase.org/topics/22';

/** The questions of GitHub's form, in its order, the way they stand in its public repository. */
export function githubNotice(form: NoticeForm): string {
  const whole = !form.files?.length;
  const qa: [string, string][] = [
    [
      "Are you the copyright holder or authorized to act on the copyright owner's behalf? If you are submitting this notice on behalf of a company, please be sure to use an email address on the company's domain. If you use a personal email address for a notice submitted on behalf of a company, we may not be able to process it.",
      form.behalfOf
        ? "Yes, I am authorized to act on the copyright owner's behalf."
        : 'Yes, I am the copyright holder.'
    ],
    ['Does your claim involve content on GitHub or npm.js?', 'GitHub'],
    [
      "Please describe the nature of your copyright ownership or authorization to act on the owner's behalf.",
      form.behalfOf ? `Acting for ${form.behalfOf}.` : `${form.name} is the author and owner of the work.`
    ],
    [
      'Please provide a detailed description of the original copyrighted work that has allegedly been infringed.',
      form.work
    ],
    [
      'If the original work referenced above is available online, please provide a URL.',
      form.workUrl || 'Not available online.'
    ],
    [
      'We ask that a DMCA takedown notice list every specific file in the repository that is infringing, unless the entire contents of the repository are infringing on your copyright. Please clearly state that the entire repository is infringing, OR provide the specific files within the repository you would like removed.',
      whole ? 'The entire repository is infringing.' : 'Specific files within the repository are infringing.'
    ],
    [
      whole
        ? 'Identify the full repository URL that is infringing:'
        : 'Identify only the specific file URLs within the repository that is infringing:',
      [...form.urls, ...(form.files ?? [])].join('\n')
    ],
    ['Describe how the content infringes and how a license, if there is one, is violated.', form.claim],
    [
      'What would be the best solution for the alleged infringement?',
      form.remedy || 'Reported content must be removed'
    ],
    [
      'I have a good faith belief that use of the copyrighted materials described above on the infringing web pages is not authorized by the copyright owner, or its agent, or the law.',
      form.goodFaith ? 'Yes' : 'No'
    ],
    [`I have taken [fair use](${LUMEN_FAIR_USE}) into consideration.`, form.goodFaith ? 'Yes' : 'No'],
    [
      'I swear, under penalty of perjury, that the information in this notification is accurate and that I am the copyright owner, or am authorized to act on behalf of the owner, of an exclusive right that is allegedly infringed.',
      form.perjury ? 'Yes' : 'No'
    ],
    [
      'So that we can get back to you, please provide either your telephone number or physical address.',
      [form.address, form.phone].filter(Boolean).join('\n')
    ],
    ['Please type your full name for your signature.', form.signature]
  ];
  return qa.map(([question, answer]) => `**${question}**\n\n${answer}`).join('\n\n');
}

export function githubCounter(form: CounterForm): string {
  const qa: [string, string][] = [
    [
      "Are you the owner of the content that has been disabled, or authorized to act on the owner's behalf?",
      'Yes, I am the owner of the content that has been disabled.'
    ],
    [
      "What files were taken down? Please provide URLs for each file, or if the entire repository, the repository's URL.",
      form.urls.join('\n')
    ],
    [
      'Do you want to make changes to your repository or do you want to dispute the notice?',
      'Dispute the notice.'
    ],
    [
      'Is there anything else you think we should know about why you believe the material was removed as a result of a mistake?',
      form.reason
    ],
    [
      'I swear, under penalty of perjury, that I have a good-faith belief that the material was removed or disabled as a result of a mistake or misidentification of the material to be removed or disabled.',
      form.perjury ? 'Yes' : 'No'
    ],
    [
      'I consent to the jurisdiction of Federal District Court for the judicial district in which my address is located (if in the United States, otherwise the Northern District of California where GitHub is located), and I will accept service of process from the person who provided the DMCA notification or an agent of such person.',
      form.jurisdiction ? 'Yes' : 'No'
    ],
    [
      'So that the complaining party can get back to you, please provide both your telephone number and physical address.',
      [form.address, form.phone].filter(Boolean).join('\n')
    ],
    ['Please type your full legal name below to sign this request.', form.signature]
  ];
  return qa.map(([question, answer]) => `**${question}**\n\n${answer}`).join('\n\n');
}

/** The notice as plain text, the way every other platform passes it on with its mail. */
export function noticeText({ notice, kind }: Pick<TakedownCase, 'notice' | 'kind'>): string {
  if (!notice) return '';
  const { mark } = notice;
  return [
    `Reported by: ${notice.name}${notice.behalfOf ? `, for ${notice.behalfOf}` : ''}`,
    `Email: ${notice.email}`,
    `Address: ${notice.address}`,
    `Phone: ${notice.phone}`,
    kind === 'trademark' && mark
      ? `Trademark: ${mark.name}, registration ${mark.registration} (${mark.office}), for ${mark.goods}`
      : `Description of original work: ${notice.work}`,
    notice.workUrl && `Links to original work: ${notice.workUrl}`,
    `Reported material: ${[...notice.urls, ...(notice.files ?? [])].join('\n')}`,
    `Description of infringement: ${notice.claim}`,
    notice.remedy && `Asked for: ${notice.remedy}`,
    'I have good faith belief that use of the material in the manner complained of is not authorized by the copyright owner, its agent, or the law.',
    notice.perjury &&
      'The information in this notification is accurate, and I state under penalty of perjury that I am authorized to act on behalf of the copyright owner.',
    `Signature: ${notice.signature}`
  ]
    .filter(Boolean)
    .join('\n');
}

export function counterText({ counter }: Pick<TakedownCase, 'counter'>): string {
  if (!counter) return '';
  return [
    `Material that was removed: ${counter.urls.join('\n')}`,
    counter.reason,
    'I swear, under penalty of perjury, that I have a good faith belief that the material was removed or disabled as a result of mistake or misidentification.',
    'I consent to the jurisdiction of the Federal District Court for my address and will accept service of process from the person who sent the notice or their agent.',
    `Name: ${counter.name}`,
    `Address: ${counter.address}`,
    `Phone: ${counter.phone}`,
    `Email: ${counter.email}`,
    `Signature: ${counter.signature}`
  ].join('\n');
}

const README = 'https://github.com/github/dmca/blob/master/README.md';

/** What stands in github.com/github/dmca. */
export function publicNotice(item: TakedownCase, which: 'notice' | 'counter'): string {
  const form = which === 'notice' ? item.notice : item.counter;
  if (!form) return '';
  const body = which === 'notice' ? githubNotice(item.notice!) : githubCounter(item.counter!);
  const warned = which === 'notice' && item.entries.some(({ title }) => title === 'Owner notified');
  const top = warned
    ? `Before disabling any content in relation to this takedown notice, GitHub\n- contacted the owners of some or all of the affected repositories to give them an opportunity to [make changes](https://docs.github.com/en/github/site-policy/dmca-takedown-policy#a-how-does-this-actually-work).\n- provided information on how to [submit a DMCA Counter Notice](https://docs.github.com/en/articles/guide-to-submitting-a-dmca-counter-notice).\n\nTo learn about when and why GitHub may process some notices this way, please visit our [README](${README}).\n\n---\n\n`
    : '';
  return top + redact(body, form);
}

/** One line about where it stands, for people inside the world and for prompts. */
export function standing(item: TakedownCase): string {
  const day = (at: number | undefined): string =>
    at ? new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' }) : '';
  return {
    letter: `They wrote directly${item.feeCents ? ` and want ${usd(item.feeCents)} for a licence` : ''}. No platform is involved yet.`,
    received: 'The notice arrived and has not been read yet.',
    returned: `The notice came back: ${item.missing?.join('; ') || 'there was a question'}.`,
    notified: `The owner has until ${day(item.dueAt)} to make changes; after that it is disabled.`,
    removed: `Removed on ${day(item.removedAt)}. No counter-notice so far.`,
    countered: `A counter-notice was sent. It comes back on ${day(item.backAt)} unless a court action is shown.`,
    court: 'A court action was shown. It stays offline until the court has decided.',
    restored: `Back online since ${day(item.endedAt)}.`,
    refused: 'The platform did not act on the notice.',
    withdrawn: 'The notice was taken back.',
    settled: 'Settled between the two.',
    closed: 'Closed.'
  }[item.stage];
}
