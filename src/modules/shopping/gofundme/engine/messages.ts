import { clock, HOUR } from '@/kernel/clock';
import { deliverEmail, notify } from '@/world/comms';
import type { Ms } from '@/contracts/common';

export const SITE = 'https://www.gofundme.com';
export const SUPPORT = 'support@gofundme.com';
export const SAFETY = 'trustandsafety@gofundme.com';

export const campaignPath = (slug: string): string => `/f/${slug}`;
export const campaignUrl = (slug: string): string => `${SITE}${campaignPath(slug)}`;
export const managePath = (id: string, tab = ''): string => `/manage/${id}${tab && `/${tab}`}`;

const escape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const page = (heading: string, paragraphs: string[], button?: { label: string; path: string }): string =>
  `<div style="background:#f5f5f5;padding:24px 12px;font-family:'GoFundMe Sans','Trebuchet MS',sans-serif;color:#232323"><div style="max-width:560px;margin:0 auto;background:#fff;border-radius:24px;padding:32px">
<div style="color:#4a9d44;font-size:24px;font-weight:800;letter-spacing:-.6px;text-align:center">gofundme</div>
<h1 style="font-size:26px;line-height:32px;letter-spacing:-.4px;margin:26px 0 14px">${escape(heading)}</h1>
${paragraphs.map((text) => `<p style="font-size:16px;line-height:24px;margin:0 0 14px">${escape(text).replace(/\n/g, '<br>')}</p>`).join('\n')}
${button ? `<p style="margin:24px 0 6px"><a href="${SITE}${button.path}" style="display:inline-block;background:#274a34;border-radius:100px;color:#ccf88e;font-size:16px;font-weight:700;padding:14px 26px;text-decoration:none">${escape(button.label)}</a></p>` : ''}</div></div>`;

export function mailPlayer(input: {
  subject: string;
  heading?: string;
  paragraphs: string[];
  button?: { label: string; path: string };
  from?: 'updates' | 'safety';
  /** Who wrote it, when it comes from an organiser and not from GoFundMe. */
  sender?: string;
  threadId?: string;
  important?: boolean;
  at?: Ms;
}): string | undefined {
  const { subject, heading = subject, paragraphs, button, from = 'updates', sender, ...rest } = input;
  return deliverEmail({
    ...rest,
    from:
      from === 'safety'
        ? { name: 'GoFundMe Trust & Safety', email: SAFETY }
        : { name: sender ? `${sender} via GoFundMe` : 'GoFundMe', email: 'noreply@gofundme.com' },
    subject,
    text: [heading, ...paragraphs, button && `${button.label}: ${SITE}${button.path}`]
      .filter(Boolean)
      .join('\n\n'),
    html: page(heading, paragraphs, button),
    category: 'updates',
    brand: 'gofundme',
    provenance: sender || from === 'safety' ? 'simulated' : 'system'
  })?.threadId;
}

/** Rings, unless it is old news after an absence. */
export function ring(input: { title: string; body: string; path: string; group: string; at?: Ms }): void {
  const at = input.at ?? clock.now();
  if (clock.now() - at < 36 * HOUR) notify({ appId: 'gofundme', ...input, at });
}
