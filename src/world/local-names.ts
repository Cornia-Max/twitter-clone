import { rng } from '@/kernel/rng';
import { actors } from './actors';
import type { Id } from '@/contracts/common';

/* People who serve one country are named as people there are. Invented: ordinary first names with ordinary last names. */

type Presents = 'feminine' | 'masculine';
type Names = Record<Presents | 'last', string>;

const NAMES: Record<string, Names> = {
  JM: {
    feminine: 'Shanice Kerry-Ann Marcia Simone Tashoy Nadine Keisha Althea Camille Donna Latoya Sandrine',
    masculine: 'Andre Dwight Omar Ricardo Kemar Devon Garfield Leroy Marlon Damion Oral Courtney',
    last: 'Campbell Brown Grant Bailey Gordon Reid Morrison Whyte Clarke Francis Dacres Hyde Powell Lawes McKenzie'
  },
  US: {
    feminine: 'Angela Denise Karen Maria Nicole Tamika Rebecca Lisa Priscilla Heather',
    masculine: 'Marcus Daniel Brian Luis Kevin Terrence Scott Anthony Jason Raymond',
    last: 'Miller Johnson Ramirez Nguyen Carter Sullivan Brooks Ortiz Washington Hayes Kowalski Bennett'
  },
  GB: {
    feminine: 'Rachel Gemma Priya Helen Siobhan Lucy Aisha Joanne Bethany Karen',
    masculine: 'Darren Imran Stuart Callum Gareth Neil Tom Kwame Lee Martin',
    last: 'Hughes Patel Walker Shah Thompson Okafor Bennett Murphy Clarke Evans Barker Whitfield'
  },
  CA: {
    feminine: 'Melanie Chantal Harpreet Kristen Amélie Jessica Naomi Lauren Mei Stephanie',
    masculine: 'Ryan Étienne Gurpreet Trevor Colin Jason Luc Aaron Wei Derek',
    last: 'Tremblay MacDonald Singh Wong Gagnon Campbell Fraser Dhillon Roy Peterson Chan Morin'
  },
  NG: {
    feminine: 'Ngozi Funmilayo Aisha Chiamaka Bukola Halima Ifeoma Yetunde Blessing Zainab',
    masculine: 'Chinedu Tunde Musa Emeka Babatunde Ibrahim Segun Uche Yusuf Obinna',
    last: 'Okafor Adeyemi Bello Eze Balogun Abubakar Nwosu Ogunleye Danjuma Okonkwo Lawal Ojo'
  },
  IN: {
    feminine: 'Kavita Sunita Priya Lakshmi Meera Anjali Rekha Shabana Deepa Nandini',
    masculine: 'Rajesh Suresh Arvind Imran Vikram Manoj Sanjay Prakash Harish Ravi',
    last: 'Sharma Patil Reddy Khan Iyer Verma Nair Singh Das Kulkarni Yadav Joshi'
  },
  DE: {
    feminine: 'Sabine Katrin Ayşe Julia Petra Claudia Nadine Anke Franziska Miriam',
    masculine: 'Thomas Stefan Jörg Mehmet Andreas Markus Sven Matthias Tobias Holger',
    last: 'Müller Schneider Wagner Yılmaz Hoffmann Krüger Neumann Vogel Lange Schreiber Brandt Peters'
  }
};

/** The same person for the same seed. Undefined where nobody has written down how people are called. */
export function localName(seed: string, country: string): { name: string; presents: Presents } | undefined {
  const names = NAMES[country];
  if (!names) return undefined;
  const r = rng(`name:${seed}`);
  const presents: Presents = r.chance(0.5) ? 'feminine' : 'masculine';
  return { name: `${r.pick(names[presents].split(' '))} ${r.pick(names.last.split(' '))}`, presents };
}

/**
 * The same person for the same seed, called like nobody else this world has met: the officer who made the arrest and the
 * lawyer who comes for the player are not both Tamika Ramirez.
 */
export function ownName(id: Id, seed: string, country: string): ReturnType<typeof localName> {
  const { byId } = actors.get();
  const taken = new Set(Object.values(byId).flatMap((other) => (other.id === id ? [] : other.name)));
  const all = [
    localName(seed, country),
    ...Array.from({ length: 8 }, (_, i) => localName(`${seed}:${i}`, country))
  ];
  // Whoever has been met keeps the name they gave.
  return (
    all.find((one) => one && one.name === byId[id]?.name) ??
    all.find((one) => one && !taken.has(one.name)) ??
    all[0]
  );
}
