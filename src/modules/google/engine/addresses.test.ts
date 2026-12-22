import { describe, expect, it, vi } from 'vitest';
import {
  companyAt,
  departmentOf,
  isAddress,
  looksRandom,
  nameFromLocal,
  parseAddresses,
  privateMailboxExists,
  registrable,
  sameMailbox
} from './addresses';
import { isTaken, passwordProblem, suggestions, usernameProblem } from '../account/names';
import { junkAddress } from './spam';

const { domain } = vi.hoisted(() => ({ domain: vi.fn() }));
vi.mock('@/mirror', () => ({ mirror: { domain } }));

describe('addresses', () => {
  it('reads what people paste into the To field', () => {
    const { valid, invalid } = parseAddresses(
      'Ann Lee <ann@example.com>, "Doe, J." <j@x.org>; bob@y.co.uk, nonsense'
    );
    expect(valid).toEqual([
      { name: 'Ann Lee', email: 'ann@example.com' },
      { name: 'Doe, J.', email: 'j@x.org' },
      { name: '', email: 'bob@y.co.uk' }
    ]);
    expect(invalid).toEqual(['nonsense']);
  });
  it('knows whose company an address is, and is not taken in by a lookalike', () => {
    expect(companyAt('receipts@mail.stripe.com')).toBe('stripe.com');
    expect(companyAt('partnerships@spheron.ai')).toMatch(/^spheron\./);
    expect(companyAt('press@anthropic.com')).toBe('anthropic.com');
    for (const other of [
      'billing@stripe-billing.com',
      'x@stripe.com.pay.io',
      'google@gmail.com',
      'a@corx.com'
    ])
      expect(companyAt(other)).toBeUndefined();
  });
  it('knows a malformed address', () => {
    for (const good of ['a.b+c@mail.example.com', 'x_1@a-b.io']) expect(isAddress(good)).toBe(true);
    for (const bad of ['a@b', 'a..b@c.com', '.a@c.com', 'a@-c.com', 'a b@c.com', '@c.com'])
      expect(isAddress(bad)).toBe(false);
  });
  it('treats dotted and tagged Gmail addresses as one mailbox', () => {
    expect(sameMailbox('Alex.Rivera+news@gmail.com', 'alexrivera@googlemail.com')).toBe(true);
    expect(sameMailbox('a.b@corp.com', 'ab@corp.com')).toBe(false);
  });
  it('tells people, offices and keyboard mashing apart', () => {
    expect(departmentOf('Support@acme.com')?.id).toBe('support');
    expect(departmentOf('maria.lopez@acme.com')).toBeUndefined();
    expect(['asdfghjk', 'xkcqwrtz', 'zzzzzzz1'].every(looksRandom)).toBe(true);
    expect(['maria.lopez88', 'schwartz', 'thomas', 'jkim2001', 'krzysztof'].some(looksRandom)).toBe(false);
    expect(privateMailboxExists('sdkfjhgwkjr@gmail.com')).toBe(false);
    expect(nameFromLocal('maria.lopez88')).toBe('Maria Lopez');
    expect(registrable('mail.bbc.co.uk')).toBe('bbc.co.uk');
  });
  it('gives invented junk senders a domain that is nobody\u2019s', async () => {
    domain.mockResolvedValueOnce({ registered: false }).mockResolvedValue({ registered: true });
    expect(await junkAddress('Winner Dept@big-lottery.com')).toMatch(
      /^winnerdept@big-lottery\.(?!com|example)\w+$/
    );
    expect(await junkAddress('')).toBe('info@mail.example');
  });
});

describe('choosing a Gmail address', () => {
  it('applies the rules in Google\u2019s words', () => {
    expect(usernameProblem('abc')).toMatch(/between 6 and 30/);
    expect(usernameProblem('alex_rivera')).toMatch(/only letters/);
    expect(usernameProblem('alex..rivera')).toMatch(/consecutive/);
    expect(usernameProblem('12345678')).toMatch(/alphabetical/);
    expect(usernameProblem('alex.rivera.builds')).toBeNull();
  });
  it('has lost the obvious names to the first two billion users', () => {
    expect(isTaken('john.smith')).toBe(true);
    expect(isTaken('jsmith')).toBe(true);
  });
  it('suggests addresses that are free', () => {
    const offered = suggestions('Alex', 'Rivera', 1998);
    expect(offered).toHaveLength(2);
    for (const name of offered) expect([usernameProblem(name), isTaken(name)]).toEqual([null, false]);
  });
  it('refuses weak passwords', () => {
    expect(passwordProblem('short1')).toMatch(/8 characters/);
    expect(passwordProblem('password123')).toMatch(/stronger/);
    expect(passwordProblem('Tr1ckyHorse!')).toBeNull();
  });
});
