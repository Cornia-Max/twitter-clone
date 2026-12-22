import { describe, expect, it } from 'vitest';
import { languageOf } from './language';

const long = (text: string): string => `${text} `.repeat(6);

describe('languageOf', () => {
  it('tells languages apart by their common words', () => {
    expect(
      languageOf(long('The history of tea is long and it spread with the trade routes to Europe.'))
    ).toBe('en');
    expect(
      languageOf(long('Der Tee ist ein Getränk und wird mit heißem Wasser zubereitet, nicht kalt.'))
    ).toBe('de');
    expect(languageOf(long('Le thé est une boisson, les feuilles sont infusées dans une théière.'))).toBe(
      'fr'
    );
  });
  it('knows scripts by their letters', () => {
    expect(
      languageOf(long('お茶は、チャノキの葉や茎を加工して作られる飲み物である。それは世界中で飲まれている。'))
    ).toBe('ja');
    expect(languageOf(long('Чай является напитком, получаемым варкой листа чайного куста.'))).toBe('ru');
  });
  it('says nothing about a text too short or too mixed to tell', () => {
    expect(languageOf('Tee und Kaffee')).toBeUndefined();
    expect(languageOf(long('NVDA 135.42 AAPL 210.10 MSFT 412.77 GOOG 188.01 AMZN 199.40'))).toBeUndefined();
  });
});
