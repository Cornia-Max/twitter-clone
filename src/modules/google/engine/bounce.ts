import { hash, rng } from '@/kernel/rng';
import { domainOf } from './addresses';
import { escapeHtml } from './quote';
import type { Email, EmailAddress } from '@/contracts/comms';

export type BounceReason =
  /** The domain exists, the mailbox does not. */
  | 'no_user'
  /** Nothing is registered under that name. */
  | 'no_domain'
  /** The domain exists but takes no mail. */
  | 'no_mx'
  | 'limit'
  /** Gmail takes nothing from this sender any more. */
  | 'blocked';

export const DAEMON: EmailAddress = {
  name: 'Mail Delivery Subsystem',
  email: 'mailer-daemon@googlemail.com'
};

const transaction = (seed: string): string => {
  const r = rng(seed);
  const hex = (n: number): string => Array.from({ length: n }, () => r.int(0, 15).toString(16)).join('');
  return `${hex(14)}-${hex(12)}si${r.int(1_000_000, 9_999_999)}${hex(3)}.${r.int(10, 99)}`;
};

/** What Google's mail server writes back when a message cannot be delivered. */
export function bounceMail(
  address: string,
  reason: BounceReason,
  original: Email
): Pick<Email, 'subject' | 'text' | 'html'> {
  const domain = domainOf(address);
  const id = transaction(`${original.id}:${address}`);
  const gmail = /^(gmail|googlemail)\.com$/.test(domain);
  const ip = `142.250.${hash(domain) % 255}.${hash(address) % 255}`;
  const parts = {
    no_user: {
      title: 'Address not found',
      lead: [
        'Your message wasn\u2019t delivered to ',
        ' because the address couldn\u2019t be found, or is unable to receive mail.'
      ],
      more: 'https://support.google.com/mail/?p=NoSuchUser',
      response: gmail
        ? `550 5.1.1 The email account that you tried to reach does not exist. Please try double-checking the recipient's email address for typos or unnecessary spaces. For more information, go to https://support.google.com/mail/?p=NoSuchUser ${id} - gsmtp`
        : `The response from the remote server was:\n550 5.1.1 <${address}>: Recipient address rejected: User unknown in virtual mailbox table`
    },
    no_domain: {
      title: 'Address not found',
      lead: [
        'Your message wasn\u2019t delivered to ',
        ` because the domain ${domain} couldn\u2019t be found. Check for typos or unnecessary spaces and try again.`
      ],
      more: 'https://support.google.com/mail/?p=BadRcptDomain',
      response: `DNS Error: DNS type 'mx' lookup of ${domain} responded with code NXDOMAIN Domain name not found: ${domain}`
    },
    no_mx: {
      title: 'Message not delivered',
      lead: ['There was a problem delivering your message to ', '. See the technical details below.'],
      more: 'https://support.google.com/mail/answer/7720',
      response: `The recipient server did not accept our requests to connect. For more information, go to https://support.google.com/mail/answer/7720 [${domain} ${ip}: timed out]`
    },
    blocked: {
      title: 'Message blocked',
      lead: ['Your message to ', ' has been blocked. See technical details below for more information.'],
      more: 'https://support.google.com/mail/?p=UnsolicitedMessageError',
      response: `550 5.7.1 [${ip}] Our system has detected that this message is likely unsolicited mail. To reduce the amount of spam sent to Gmail, this message has been blocked. For more information, go to https://support.google.com/mail/?p=UnsolicitedMessageError ${id} - gsmtp`
    },
    limit: {
      title: 'Message not delivered',
      lead: ['You have reached a limit for sending mail. Your message to ', ' was not sent.'],
      more: 'https://support.google.com/mail/answer/22839',
      response: `550 5.4.5 Daily user sending limit exceeded. For more information on Gmail sending limits go to https://support.google.com/a/answer/166852 ${id} - gsmtp`
    }
  }[reason];

  const text = `** ${parts.title} **\n\n${parts.lead[0]}${address}${parts.lead[1]}\n\nLearn more here: ${parts.more}\n\nThe response was:\n\n${parts.response}`;
  const html = `<div style="font-family:Roboto,Arial,sans-serif;max-width:600px;margin:0 auto;padding:12px 0"><div style="background:#f5f5f5;border-bottom:1px solid #ddd;border-radius:3px;padding:32px 24px"><table role="presentation" style="border-collapse:collapse"><tr><td style="vertical-align:top;padding-right:20px"><div style="width:48px;height:48px;border-radius:24px;background:#d93025;color:#ffffff;font:bold 30px/48px Arial,sans-serif;text-align:center">!</div></td><td><h2 style="font-size:20px;color:#212121;font-weight:bold;margin:0 0 16px">${parts.title}</h2><p style="font-size:14px;line-height:21px;color:#646464;margin:0">${escapeHtml(parts.lead[0])}<b style="color:#212121">${escapeHtml(address)}</b>${escapeHtml(parts.lead[1])}</p><p style="margin:20px 0 0"><a href="${parts.more}" style="color:#4285f4;text-decoration:none;text-transform:uppercase;font-size:14px;font-weight:bold">Learn more</a></p></td></tr></table></div><p style="font-size:13px;color:#555;margin:20px 0 6px">The response was:</p><p style="font-family:monospace;font-size:13px;line-height:19px;color:#333;margin:0;white-space:pre-wrap;word-break:break-word">${escapeHtml(parts.response)}</p></div>`;
  return { subject: 'Delivery Status Notification (Failure)', text, html };
}
