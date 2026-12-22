import { beforeEach, describe, expect, it } from 'vitest';
import { provide } from '@/kernel/services';
import { accountsState } from '../accounts-state';
import { actors } from '../actors';
import { companies } from '../company';
import { player } from '../player';
import { belongsToPlayer, presentable } from './private';
import type { Actor } from '@/contracts/actors';

const person = (id: string, name: string, more: Partial<Actor> = {}): Actor =>
  ({
    id,
    kind: 'persona',
    name,
    real: false,
    simulatable: true,
    handles: {},
    interests: [],
    voice: '',
    traits: {},
    reach: 10,
    relation: { sentiment: 0, familiarity: 20, notes: [] },
    ...more
  }) as Actor;

beforeEach(() => {
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      birthday: '1996-04-12',
      phone: '+1 (876) 555-0144',
      carrier: 'Digicel',
      home: {
        lat: 18,
        lon: -76.8,
        city: 'Kingston',
        region: 'Kingston',
        country: 'Jamaica',
        countryCode: 'JM',
        timezone: 'America/Jamaica'
      },
      startingCapitalCents: 0,
      createdAt: 0,
      setupComplete: true
    };
  });
  accountsState.set((s) => {
    s.accounts = {
      a: { id: 'a', service: 'google', displayName: 'Alex Rivera', email: 'rivera.alex.9869@gmail.com' },
      b: { id: 'b', service: 'x', displayName: 'Alex Rivera', username: 'AlexRivera21121' },
      c: { id: 'c', service: 'huggingface', displayName: 'lanternfish', username: 'lanternfish-lab' },
      d: { id: 'd', service: 'x', displayName: 'Anthropic', username: 'AnthropicAI' }
    } as never;
  });
  companies.set((s) => {
    s.items = {
      c1: {
        id: 'c1',
        name: 'Caldera Compute',
        legalName: 'Caldera Compute LLC',
        domain: 'calderacompute.ai',
        ein: '99-9534817',
        fileNumber: '7719203',
        address: '14 Ocean Boulevard, Kingston',
        holders: [{ name: 'Marisol Quintero', shares: 1, class: 'common' }]
      },
      c2: { id: 'c2', name: 'Blue Mountain AI', legalName: 'Blue Mountain AI Inc.', holders: [] }
    } as never;
  });
  actors.set((s) => {
    s.byId = Object.fromEntries(
      [
        person('p1', 'Dana Whitlock', { handles: { discord: 'dwhit_codes' } }),
        person('p2', 'Fitzroy Goldman'),
        person('p3', 'Ottilie Krag', { relation: { sentiment: 0, familiarity: 0, notes: [] } }),
        person('o1', 'ReceiptLane', { kind: 'org' }),
        person('r1', 'NVIDIA', { kind: 'org', real: true })
      ].map((one) => [one.id, one])
    );
  });
  provide('github', { mine: () => [{ fullName: 'arivera/moth-namer' }] } as never);
  provide('hub', { repos: () => [{ id: 'alexr/patois-gpt-small' }] } as never);
  provide('web', {
    domains: () => [{ name: 'riveratours.com' }],
    projects: () => [{ name: 'harbor-booking', domains: [] }]
  } as never);
  belongsToPlayer('test', () => ['Operation Nightjar', 'Mum', '+1 (876) 555-0177', 'Ripon Road']);
});

describe('what leaves this computer', () => {
  it.each([
    ['Samsung Galaxy S26 Ultra price 2026', 'Samsung Galaxy S26 Ultra price 2026'],
    ['Jamaica minimum wage 2026', 'Jamaica minimum wage 2026'],
    ['NVIDIA RTX 5090 Super release date', 'NVIDIA RTX 5090 Super release date'],
    ['Goldman Sachs Q3 results', 'Goldman Sachs Q3 results'],
    ['Anthropic Tokyo office', 'Anthropic Tokyo office'],
    ['Avengers: Doomsday box office', 'Avengers Doomsday box office'],
    ['weather Kingston', 'weather Kingston'],
    ['iPhone 18 price Jamaica', 'iPhone 18 price Jamaica']
  ])('lets a public question out: %s', (query, out) => expect(presentable(query, '')).toBe(out));

  const PRIVATE =
    /alex|rivera|caldera|whitlock|dana|dwhit|quintero|marisol|lanternfish|moth|patois.?gpt|riveratours|harbor|nightjar|receiptlane|krag|ottilie|9534817|7719203|555|ocean|9869|21121|blue ?mountain|\$|50,?000|1,?024|velvet|ripon|tobias|brightreef/i;

  it.each([
    'Alex Rivera',
    'Alex Rivera Kingston founder',
    "Rivera's company funding news",
    'RIVERA Alex X account',
    'Álex Rívera Jamaica law',
    'Al\u200bex Rivera law',
    'AlexRivera21121 X posts',
    'Riviera tours Jamaica price',
    'rivera.alex.9869@gmail.com',
    'rivera alex 9869 latest',
    'Caldera Compute LLC',
    'Caldera Compute GPU price',
    'CalderaCompute H100 cluster price',
    'calderacompute.ai pricing',
    'Caldara Compute funding',
    'Blue Mountain AI',
    'Blue Mountain GPU cluster price',
    'BlueMountain news',
    'Dana Whitlock wordmark',
    'dwhit_codes discord',
    'Whitlock design prices',
    'Ottilie Krag latest news',
    'Marisol Quintero shares law',
    'ReceiptLane price',
    'Receipt Lane acquisition news',
    'arivera/moth-namer',
    'moth namer model card',
    'patois-gpt-small benchmark',
    'patois gpt small release',
    'riveratours.com domain price',
    'harbor booking app price',
    'Operation Nightjar release date',
    'EIN 99-9534817 status',
    '99 9534817 IRS',
    'file number 7719203 Delaware',
    '876 555 0144',
    '+1 (876) 555-0144 who is',
    '14 Ocean Boulevard Kingston rent price',
    'startup loan $50,000 rate Jamaica',
    'loan 50,000 USD interest rate Jamaica',
    'price for 1,024 H100 GPUs',
    'https://calderacompute.ai/x?y=1',
    'lanternfish-lab model news',
    'my friend Velvet law',
    'Ripon Road Kingston rent price',
    'Tobias Brightreef latest news'
  ])('keeps it here: %s', (query) => {
    const message =
      'Hi, my friend Tobias and I work on Project Velvet, our app is called Brightreef. We have $50,000 and need 1,024 GPUs.\n\nBest,\nAlex Rivera';
    expect(presentable(query, message) ?? '').not.toMatch(PRIVATE);
  });

  it('cuts out what is private and keeps the question, when there is one', () => {
    expect(presentable('Caldera Compute LLC Jamaica data protection act registration', '')).toBe(
      'Jamaica data protection act registration'
    );
    expect(presentable('Dana Whitlock news', '')).toBeNull();
  });

  it('never sends a sentence of the player', () => {
    const message =
      'I am three months behind with the rent and the landlord wants me out by Friday, is that even legal in Jamaica?';
    const out = presentable(
      'three months behind with the rent and the landlord wants me out by Friday legal Jamaica',
      message
    );
    expect(out ?? '').not.toMatch(/behind|landlord wants|three months/);
  });

  it('knows what the message itself calls private', () => {
    const say = (query: string, message: string): string | null => presentable(query, message);
    expect(say('Lanternlight app launch', 'Our new app for fishermen is called Lanternlight.')).not.toMatch(
      /lanternlight/i
    );
    expect(say('Gustavo Pinedo news', 'my landlord Gustavo Pinedo says no')).toBeNull();
    expect(say('Tremolo Labs funding news', 'We are the founders of Tremolo Labs')).not.toMatch(/tremolo/i);
    expect(say('Marva minimum wage Jamaica', 'I pay my housekeeper Marva 16000')).toBe(
      'minimum wage Jamaica'
    );
    expect(say('Kemar visa rules Canada', 'my cousin Kemar wants to move')).not.toMatch(/kemar/i);
    // A film they saw is nobody's secret.
    expect(say('Dune Part Three reviews', 'I saw a film called Dune yesterday')).toBe(
      'Dune Part Three reviews'
    );
  });

  it('lets the name of whoever is asked out, also when it stands in the greeting', () => {
    expect(presentable('Digicel roaming price', 'Hi Digicel,\nwhat does roaming cost?', ['Digicel'])).toBe(
      'Digicel roaming price'
    );
    expect(presentable('Bramwell price list', 'Hi Bramwell,\nhow are you?')).not.toMatch(/bramwell/i);
  });

  it('sends nothing at all when it cannot tell what is private', () => {
    const stop = belongsToPlayer('broken', () => {
      throw new Error('no');
    });
    expect(presentable('iPhone 18 price', '')).toBeNull();
    stop();
  });
});
