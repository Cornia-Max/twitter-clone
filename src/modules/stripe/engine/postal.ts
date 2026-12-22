/** Countries whose addresses have no postal code, or none that anybody writes. */
const WITHOUT = new Set(
  'AE AG AO AW BF BI BJ BO BQ BS BW BZ CD CF CG CI CM CW DJ DM ER FJ GD GH GM GN GQ GY HK JM KI KM KN LC ML MO MR MS MW NR QA RW SB SC SL SR ST SX TD TG TL TO TV UG VU WS YE ZW'.split(
    ' '
  )
);
/** Where card networks compare the code with what the bank of the card knows. */
const CHECKED: Record<string, { label: string; form: RegExp; problem: string }> = {
  US: { label: 'ZIP', form: /^\d{5}$/, problem: 'Enter a 5-digit ZIP code.' },
  CA: {
    label: 'Postal code',
    form: /^[a-z]\d[a-z] ?\d[a-z]\d$/i,
    problem: 'Enter a postal code like K1A 0B1.'
  },
  GB: {
    label: 'Postal code',
    form: /^[a-z]{1,2}\d[a-z\d]? ?\d[a-z]{2}$/i,
    problem: 'Enter a postal code like SW1A 1AA.'
  }
};

/** What a payment page asks for. With a card alone only where it is checked; with a whole address wherever there is one. */
export const postalLabel = (country: string, wholeAddress?: boolean): string | null =>
  CHECKED[country]?.label ?? (wholeAddress && !WITHOUT.has(country) ? 'Postal code' : null);
export const postalProblem = (country: string, code: string): string | null =>
  CHECKED[country] && !CHECKED[country].form.test(code.trim()) ? CHECKED[country].problem : null;
