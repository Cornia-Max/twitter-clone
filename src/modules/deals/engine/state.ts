import { createSlice } from '@/kernel/slice';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

/** How the player signs: a name in one of the typefaces, or their own strokes as an SVG path in a 460 x 140 box. */
export interface SignatureStyle {
  fullName: string;
  initials: string;
  mark: { kind: 'typed'; font: number } | { kind: 'drawn'; path: string; initialsPath: string };
}

/** What DocuSign keeps about one document besides the contract itself. */
export interface Envelope {
  /** 'A1B2C3D4-...', printed at the top of every page. */
  number: string;
  viewedAt?: Ms;
  consentedAt?: Ms;
  signedAt?: Ms;
  style?: SignatureStyle;
  /** 'BF6D0E1C8A2F4B5', printed under the signature. */
  signatureId?: string;
  deleted?: boolean;
  recipientEmail?: string;
}

/** A document of the player's own that was not sent yet. */
export interface Draft {
  id: Id;
  createdAt: Ms;
  name: string;
  text: string;
  to: { name: string; email: string };
  subject: string;
  message: string;
  /** The version it replaces. */
  previousId?: Id;
}

/** A document the player keeps to send again and again. */
export interface Template {
  id: Id;
  name: string;
  text: string;
  changedAt: Ms;
}

/** Credits that wait until the player has an account at that provider. */
export interface Grant {
  id: Id;
  provider: string;
  amountCents: Cents;
  fromName: string;
  at: Ms;
  redeemedAt?: Ms;
  /** The contract it belongs to. When the player breaks that, what is left of it goes back. */
  agreementId?: Id;
  withdrawnAt?: Ms;
}

export interface Overview {
  summary: string;
  answers: { q: string; a: string }[];
}

const KEPT = 300;

export const deals = createSlice(
  'deals',
  () => ({
    signature: null as SignatureStyle | null,
    envelopes: {} as Record<Id, Envelope>,
    drafts: {} as Record<Id, Draft>,
    templates: {} as Record<Id, Template>,
    autopay: {} as Record<Id, PaySource>,
    grants: [] as Grant[],
    overviews: {} as Record<Id, Overview>,
    /** Agreements the outside world already heard about. */
    announced: {} as Record<Id, Ms>,
    /** Until when breaches of standing promises were looked for. */
    watchedUntil: {} as Record<Id, Ms>,
    nvidia: {
      inception: null as { companyId: Id; since: Ms } | null,
      /** Partner credits already given, by provider. */
      credits: {} as Record<string, Cents>,
      grantedAt: null as Ms | null
    }
  }),
  {
    compact: (s) => {
      const ids = Object.keys(s.envelopes);
      if (ids.length <= KEPT && s.grants.length <= 100) return s;
      const recent = new Set(ids.slice(-KEPT));
      const keep = <T>(map: Record<Id, T>): Record<Id, T> =>
        Object.fromEntries(Object.entries(map).filter(([id]) => recent.has(id)));
      return {
        ...s,
        envelopes: keep(s.envelopes),
        overviews: keep(s.overviews),
        announced: keep(s.announced),
        watchedUntil: keep(s.watchedUntil),
        grants: s.grants.slice(-100)
      };
    }
  }
);
