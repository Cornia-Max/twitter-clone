/**
 * Sketches of fictional people, for a world without a key and for the first second of somebody's existence. Who they really
 * are is written by Claude (casting.ts). Broad on purpose: the world is not one country.
 */
export const FIRST_NAMES =
  'Aaliyah Aaron Abel Ada Adaeze Adrian Agnieszka Ahmed Aiko Aisha Alan Alejandra Alessio Alex Alice Alina Amara Amir Amit Ana Anders Andre Andrea Aniket Anna Anton Arjun Asha Astrid Ayesha Beatriz Ben Bianca Bilal Brandon Brianna Bruno Caleb Camila Carla Carlos Carmen Cedric Chloe Chris Claire Connor Daisuke Dana Daniel Daniela Darius Darnell David Deepak Denise Derek Diego Dina Dmitri Dylan Elena Eli Elif Emeka Emily Emma Enrique Erik Esther Ethan Eva Fatima Felix Femi Filip Finn Francesca Gabriel Gaurav George Giulia Grace Greta Hana Hannah Haruto Hassan Heather Hiro Hugo Ian Ibrahim Imani Ines Ingrid Irina Isaac Isabel Ivan Jack Jada Jamal James Jana Jasmine Javier Jenna Jesse Jin Joanna Joao Joel Jonas Jordan Jose Julia Julian Kai Karan Karim Karolina Kate Kavya Keisha Kenji Kevin Khalid Kim Kofi Krzysztof Kwame Lakshmi Lars Laura Layla Leah Leila Leon Liam Lila Lin Linh Lisa Logan Luca Lucia Luis Lukas Maja Malik Manuel Marcus Margot Maria Marta Mateo Matt Maya Mei Mia Michael Miguel Mila Min-jun Mohammed Molly Monica Nadia Naomi Natalia Nate Nia Nikhil Nikolai Nina Noah Nora Oksana Oliver Olivia Omar Oscar Owen Pablo Paige Patrick Pavel Pedro Petra Phoebe Priya Quinn Rachel Rafael Rahul Rania Rasheed Ravi Rebecca Renata Ricardo Robert Rohan Rosa Ruth Ryan Sadia Sam Samira Sandra Santiago Sara Sasha Sean Sergei Shanice Shreya Simon Sofia Soren Stella Stephen Suki Sunita Tamara Tariq Tatiana Theo Thomas Tiago Tim Tomas Tyler Uma Valentina Vanessa Victor Vikram Wei Wendy Will Xavier Yara Yasmin Yuki Yusuf Zach Zainab Zoe'.split(
    ' '
  );
export const LAST_NAMES =
  'Abbott Adeyemi Ahmed Akhtar Ali Almeida Alvarez Andersen Araujo Bailey Banerjee Barnes Bauer Becker Bennett Bianchi Boateng Brooks Brown Burke Campbell Carter Castillo Chan Chaudhry Chen Clark Cohen Collins Cooper Costa Cruz Dang Das Davies Delgado Diallo Dias Dixon Doyle Dubois Edwards Eriksen Espinoza Evans Farouk Fernandez Ferrari Fischer Fitzgerald Flores Foster Fujita Garcia Ghosh Gomez Gonzalez Green Gupta Haddad Hall Hansen Harris Hassan Hayes Hernandez Hoang Hoffmann Howard Huang Hughes Hussain Ibrahim Ito Ivanov Jackson Jain James Jensen Johnson Jones Joshi Kang Kapoor Kaur Keller Kelly Khan Kim Kowalski Kumar Lam Larsen Le Lee Lewis Li Lin Lopez Lund MacDonald Mahmoud Malik Marino Martin Martinez Mbeki Mehta Mensah Meyer Miller Mitchell Moore Morales Moreau Morgan Moser Murphy Nair Nakamura Nelson Nguyen Nielsen Novak Nowak Obi Okafor Oliveira Olsen Ortiz Osei Park Parker Patel Pereira Perez Petrov Pham Phillips Popescu Popov Price Quinn Rahman Ramirez Ramos Rao Reddy Reid Reyes Ricci Rivera Roberts Rodriguez Romano Rossi Roy Russo Ryan Saito Salazar Sanchez Santos Sato Schmidt Schneider Scott Shah Sharma Silva Simmons Singh Smith Soares Sokolov Sousa Stewart Sullivan Suzuki Takahashi Tan Taylor Thapa Thomas Thompson Torres Tran Turner Usman Vargas Vasquez Verma Vogel Walker Wallace Wang Ward Watson Weber White Williams Wilson Wong Wood Wright Wu Yamamoto Yang Yilmaz Young Yusuf Zhang Zhao Zimmermann'.split(
    ' '
  );
export const PLACES =
  'Austin, TX|Lagos, Nigeria|São Paulo|Berlin|Toronto|Bengaluru|London|Brooklyn, NY|Manila|Mexico City|Warsaw|Nairobi|Seoul|Tokyo|Lisbon|Chicago|Atlanta, GA|Jakarta|Karachi|Melbourne|Dublin|Phoenix, AZ|Cairo|Istanbul|Paris|Vancouver|Pune|Ohio|Leeds|Accra|Buenos Aires|Stockholm|Denver, CO|Dhaka|Madrid|Houston|Kyiv|Singapore|Montreal|Raleigh, NC|Bogotá|Oslo|Hanoi|Detroit|Cape Town|SF|Los Angeles|Milan|Tampa, FL|somewhere in the midwest|New York|Seattle|Portland, OR|San Diego, CA|Nashville, TN|Columbus, OH|Boston|Philadelphia|Minneapolis|Kansas City, MO|Charlotte, NC|Las Vegas|Dallas, TX|San Antonio, TX|Pittsburgh|Salt Lake City|St. Louis, MO|Milwaukee|Sacramento, CA|Tulsa, OK|Buffalo, NY|Boise, ID'.split(
    '|'
  );
/**
 * Where the people one runs into online live: the audience of the large platforms as an English timeline shows it, a good
 * half of them in the United States.
 */
export const COUNTRIES = Object.entries({
  'the United States': 92,
  'the United Kingdom': 8,
  India: 7,
  Canada: 5,
  Nigeria: 4,
  Brazil: 3.5,
  Germany: 3.5,
  Australia: 3,
  Philippines: 3,
  Indonesia: 3,
  Japan: 3,
  France: 2.5,
  Mexico: 2.5,
  Spain: 2,
  'South Africa': 2,
  Turkey: 2,
  Pakistan: 1.5,
  Kenya: 1.5,
  'the Netherlands': 1.5,
  Italy: 1.5,
  Ireland: 1.2,
  Poland: 1.2,
  'Saudi Arabia': 1,
  Egypt: 1,
  Argentina: 1,
  Colombia: 1,
  'South Korea': 1,
  Vietnam: 1,
  Bangladesh: 1,
  Ghana: 1,
  Sweden: 0.8,
  Ukraine: 0.8,
  Portugal: 0.7,
  Romania: 0.6,
  Singapore: 0.6,
  Morocco: 0.6,
  Greece: 0.5,
  Malaysia: 0.8,
  Thailand: 0.8,
  'New Zealand': 0.6,
  'Trinidad and Tobago': 0.3,
  Jamaica: 0.5
}).map(([item, weight]) => ({ item, weight }));
/** The country a good half of the people one meets online live in. */
export const AMERICA = 'the United States';

const STATES =
  /, ?(?:A[KLRZ]|C[AOT]|FL|GA|HI|I[AL]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY]|DC|D\.C\.|Georgia|USA?)\b|\b(?:Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|Wisconsin|Wyoming|USA|United States)\b/;
const CITIES =
  /^(?:the )?(?:Brooklyn|Queens|Bronx|Manhattan|Harlem|NYC|Los Angeles|LA|Chicago|Houston|Phoenix|Philadelphia|Philly|San Antonio|San Diego|Dallas|Austin|Fort Worth|San Jose|Jacksonville|Columbus|Charlotte|Indianapolis|San Francisco|SF|Oakland|Seattle|Tacoma|Denver|Nashville|El Paso|Boston|Las Vegas|Detroit|Memphis|Louisville|Baltimore|Milwaukee|Albuquerque|Tucson|Fresno|Sacramento|Atlanta|Omaha|Raleigh|Miami|Minneapolis|St\.? Paul|Tulsa|Tampa|New Orleans|Cleveland|Honolulu|Cincinnati|Pittsburgh|St\.? Louis|Orlando|Buffalo|Boise|Spokane|Salt Lake City|Duluth|Syracuse|Albany|Toledo|Dayton|Akron|Des Moines|Chattanooga|Knoxville|Reno|Savannah|Baton Rouge|Shreveport|Lubbock|Madison|Portland)$/i;
/** Whether a place somebody gives in their profile is in the United States, as far as one can tell. */
export const isAmerican = (place: string): boolean => STATES.test(place) || CITIES.test(place.trim());

/** occupation | interests (comma separated) */
export const LIVES = `backend engineer|databases,rust,climbing
ML engineer|llms,gpus,papers
nurse|night shifts,true crime,cats
high school teacher|education,history,basketball
PhD student in physics|physics,coffee,memes
truck driver|trucking,country music,politics
indie hacker|saas,seo,running
graphic designer|typography,film,ai art drama
barista|music,skating,labor
accountant|excel,golf,personal finance
game developer|godot,pixel art,anime
retired machinist|woodworking,news,grandkids
crypto trader|bitcoin,charts,mma
data scientist|statistics,r,baking
stay at home dad|parenting,cooking,smart home
journalist|media,politics,tech accountability
lawyer|policy,privacy,wine
sysadmin|homelab,linux,networking
college sophomore|gaming,dorm life,football
product manager|startups,design,tennis
electrician|trades,trucks,fishing
hospital pharmacist|health,travel,kpop
musician|guitar,touring,vinyl
VC associate|startups,markets,cycling
hardware engineer|fpgas,semiconductors,sci-fi
customer support agent|tv,crochet,dogs
security researcher|infosec,privacy,ctf
photographer|cameras,hiking,cities
uber driver|local news,soccer,side hustles
freelance writer|books,substack,depression jokes
ML researcher|alignment,evals,chess
restaurant owner|food,small business,taxes
civil engineer|bridges,urbanism,f1
marketing manager|brands,growth,yoga
open source maintainer|foss,licensing,burnout
kpop stan|kpop,streaming,edits
day trader|nvda,options,memes
economics professor|macro,labor,jazz
mechanic|cars,engines,podcasts
warehouse worker|gaming,sneakers,unions
robotics student|robots,ros,anime
UX researcher|accessibility,psychology,plants
farmer|weather,equipment,prices
local politician's staffer|policy,housing,transit
AI skeptic and illustrator|art,copyright,ttrpgs
homelab hoarder|local llms,quantization,used gpus`
  .split('\n')
  .map((line) => {
    const [occupation, interests] = line.split('|');
    return { occupation, interests: interests.split(',') };
  });
export const VOICES = [
  'lowercase, no punctuation, very short',
  'dry one-liners, never explains the joke',
  'long rambling sentences with commas instead of periods',
  'normal casual American english, a bit sarcastic',
  'polite and precise, english is a second language',
  'all enthusiasm, exclamation marks, gets details wrong',
  'grumpy veteran who has seen it all before',
  'asks pointed questions, rarely states an opinion',
  'internet-poisoned slang, reaction words, "lmao" and "ngl"',
  'earnest and specific, shares own experience',
  'contrarian, starts by disagreeing',
  'mostly emoji and three word replies',
  'pedantic, corrects numbers and grammar',
  'warm, encouraging, a little cheesy',
  'suspicious of companies, assumes there is a catch',
  'mixes languages, code-switches mid sentence',
  'businesslike, short paragraphs, no jokes',
  'nerdy and excited about technical details'
];
