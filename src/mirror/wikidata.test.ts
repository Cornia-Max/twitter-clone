import { describe, expect, it } from 'vitest';
import { readCompany } from './wikidata';

const quantity = (amount: string, unit = '1') => ({ datavalue: { value: { amount, unit } } });
const when = (year: number) => ({ datavalue: { value: { time: `+${year}-00-00T00:00:00Z` } } });
const entity = (id: string) => ({ datavalue: { value: { id } } });

describe('an organisation in Wikidata', () => {
  it('takes what holds today and leaves out what ended', () => {
    const { company, asks } = readCompany('Q1', {
      labels: { en: { value: 'Somebody Ltd' } },
      descriptions: { en: { value: 'maker of things' } },
      claims: {
        P169: [
          { mainsnak: entity('Q10'), qualifiers: { P580: [when(2001)], P582: [when(2015)] } },
          { mainsnak: entity('Q11'), qualifiers: { P580: [when(2015)] } }
        ],
        P1128: [
          { mainsnak: quantity('+100'), qualifiers: { P585: [when(2019)] } },
          { mainsnak: quantity('+250'), qualifiers: { P585: [when(2024)] } }
        ],
        P2139: [
          {
            mainsnak: quantity('+5000000', 'http://www.wikidata.org/entity/Q4916'),
            qualifiers: { P585: [when(2023)] }
          }
        ],
        P571: [{ mainsnak: when(1987) }],
        P159: [{ mainsnak: entity('Q84') }],
        P856: [{ mainsnak: { datavalue: { value: 'https://www.somebody.example/' } } }]
      }
    });
    expect(company).toMatchObject({
      name: 'Somebody Ltd',
      staff: { count: 250, year: '2024' },
      revenue: { amount: 5_000_000, currency: 'EUR', year: '2023' },
      founded: '1987',
      website: 'https://www.somebody.example/'
    });
    expect(asks).toEqual({ head: 'Q11', place: 'Q84' });
  });

  it('says nothing about what is not there', () => {
    const { company } = readCompany('Q2', { labels: { en: { value: 'Corner Shop' } }, claims: {} });
    expect(company.staff).toBeUndefined();
    expect(company.revenue).toBeUndefined();
  });
});
