import type { Category, PublicServer } from './catalogue';
import type { TemplateChannel } from './templates';

/*
 * What any server of its kind has, for the seconds until Claude has said what this one is like, and for as long as Claude
 * cannot be asked. Rooms, rules and roles only: nobody says anything from here.
 */

type Rooms = Pick<PublicServer, 'groups' | 'rules' | 'regulars' | 'vibe'> & {
  roles: NonNullable<PublicServer['roles']>;
};

const text = (name: string, topic?: string, slowmodeSec?: number): TemplateChannel => ({
  name,
  topic,
  slowmodeSec
});
const forum = (name: string, topic: string, tags: string[]): TemplateChannel => ({
  name,
  kind: 'forum',
  topic,
  tags
});
const voice = (name: string): TemplateChannel => ({ name, kind: 'voice' });

const RULES = [
  'Be respectful. No harassment, hate speech or personal attacks.',
  'No spam and no self-promotion, in channels or in direct messages.',
  'Keep to the topic of the channel you are in.',
  'No NSFW content.',
  'Never share private information, yours or anybody else’s.',
  'Follow Discord’s Terms of Service and Community Guidelines.'
];
const staff = { name: 'Team', color: '#5865f2', who: 'staff' as const };
const moderators = { name: 'Moderator', color: '#2ecc71', who: 'moderator' as const };

const ROOMS: Record<Category, Rooms> = {
  Gaming: {
    vibe: 'Players of the game at every level: veterans who know every patch, beginners, people who only want a fourth for tonight. Memes, clips, complaints about balance, matchmaking and prices.',
    regulars: 'game|gaming|student|anime|esport|stream',
    rules: [...RULES, 'No cheats, exploits, boosting or account trading.', 'Mark spoilers.'],
    roles: [
      staff,
      moderators,
      { name: 'PC', color: '#3498db', who: 'regular' },
      { name: 'Console', color: '#9b59b6', who: 'regular' }
    ],
    groups: [
      {
        name: 'Community',
        channels: [
          text('general', 'Everything about the game', 5),
          text('off-topic'),
          text('memes', undefined, 10),
          text('clips-and-screenshots'),
          text('fan-art')
        ]
      },
      {
        name: 'Gameplay',
        channels: [
          text('looking-for-group', 'Platform, region, what you want to play', 30),
          text('strategy'),
          forum('questions', 'One question per post', ['Beginner', 'Technical', 'Lore', 'Solved']),
          forum('bug-reports', 'What happened, what you expected, platform', ['PC', 'Console', 'Known'])
        ]
      },
      { name: 'Voice', channels: [voice('Lobby 1'), voice('Lobby 2'), voice('Ranked')] }
    ]
  },
  Music: {
    vibe: 'Listeners and people who make music themselves. They trade songs, talk about releases and gear, and leave the radio on while they work.',
    regulars: 'music|guitar|piano|producer|band|vinyl|singer|student|art',
    rules: RULES,
    roles: [
      staff,
      moderators,
      { name: 'Producer', color: '#e67e22', who: 'regular' },
      { name: 'Listener', color: '#1abc9c', who: 'regular' }
    ],
    groups: [
      {
        name: 'Lounge',
        channels: [text('general', undefined, 5), text('introductions'), text('pets'), text('off-topic')]
      },
      {
        name: 'Music',
        channels: [
          text('now-playing', 'What are you listening to?'),
          text('recommendations'),
          text('your-music', 'Your own work. Give feedback before you ask for it.', 60),
          text('gear-and-production')
        ]
      },
      { name: 'Voice', channels: [voice('Radio'), voice('Listening Party')] }
    ]
  },
  Entertainment: {
    vibe: 'Fans who have seen everything twice and people who only came for the jokes. Hot takes, theories, spoiler fights, reaction pictures.',
    regulars: 'film|movie|series|anime|comic|student|art|photo|game',
    rules: [...RULES, 'Spoilers go behind spoiler bars.'],
    roles: [
      staff,
      moderators,
      { name: 'Regular', color: '#e67e22', who: 'regular' },
      { name: 'Artist', color: '#e91e63', who: 'regular' }
    ],
    groups: [
      {
        name: 'Community',
        channels: [
          text('general', undefined, 5),
          text('discussion'),
          text('theories', 'Spoilers in bars'),
          text('memes', undefined, 10),
          text('fan-creations'),
          text('off-topic')
        ]
      },
      { name: 'Help', channels: [text('suggestions'), text('questions')] },
      { name: 'Voice', channels: [voice('Lounge'), voice('Watch Party')] }
    ]
  },
  'Science & Tech': {
    vibe: 'Users who build with it every day, beginners who are stuck, and a few who are here to complain. Questions with code and screenshots, feature requests, bug reports, projects people are proud of.',
    regulars: 'llm|software|develop|engineer|ML|data|hacker|linux|design|student',
    rules: [...RULES, 'Search before you ask, and say what you have tried.', 'Never post API keys.'],
    roles: [
      staff,
      moderators,
      { name: 'Developer', color: '#3498db', who: 'regular' },
      { name: 'Community Helper', color: '#f1c40f', who: 'regular' }
    ],
    groups: [
      {
        name: 'Community',
        channels: [
          text('general', undefined, 5),
          text('introductions'),
          text('showcase', 'What you built'),
          text('feedback', 'Ideas and wishes for the team'),
          text('off-topic')
        ]
      },
      {
        name: 'Help',
        channels: [
          forum('help', 'One question per post, with code and the whole error', [
            'Question',
            'Bug',
            'API',
            'Billing',
            'Solved'
          ]),
          text('api-discussions'),
          text('bug-reports')
        ]
      },
      { name: 'Voice', channels: [voice('Lounge'), voice('Office Hours')] }
    ]
  },
  Education: {
    vibe: 'Learners from everywhere and the patient few who answer them. Homework, exams, long explanations at two in the morning; those who only want the answer are asked to show their work.',
    regulars: 'student|teacher|PhD|sophomore|education|research|books|tutor|nurse',
    rules: [...RULES, 'Show your own attempt when you ask.', 'No help with live exams or graded tests.'],
    roles: [
      staff,
      moderators,
      { name: 'Helper', color: '#f1c40f', who: 'regular' },
      { name: 'Student', color: '#1abc9c', who: 'regular' }
    ],
    groups: [
      {
        name: 'Community',
        channels: [text('general', undefined, 5), text('introductions'), text('resources'), text('off-topic')]
      },
      {
        name: 'Help',
        channels: [
          text('beginner-questions'),
          text('advanced-questions'),
          forum('help-forum', 'One question per post. Show what you tried.', ['Open', 'Homework', 'Solved'])
        ]
      },
      { name: 'Study rooms', channels: [voice('Silent Study'), voice('Group Study')] }
    ]
  },
  Local: {
    vibe: 'People from the same place who help each other out and complain about the weather.',
    regulars: '.',
    rules: RULES,
    roles: [staff, moderators],
    groups: [
      { name: 'Town', channels: [text('general'), text('events'), text('buy-and-sell'), text('photos')] },
      { name: 'Voice', channels: [voice('Lounge')] }
    ]
  }
};

export const roomsOf = (category: Category): Rooms => ROOMS[category];

const HINTS: [Category, RegExp][] = [
  [
    'Gaming',
    /\b(game|gaming|gamer|play(er|ing)?|esports?|minecraft|roblox|rpg|clan|guild|smp|modd?(ing|s)|speedrun|fps|mmo)\b/i
  ],
  [
    'Education',
    /\b(learn|study|student|school|university|course|exam|homework|math|science|language|tutor|college)\b/i
  ],
  ['Music', /\b(music|song|producer|dj|beats?|guitar|band|lofi|rap|spotify|radio)\b/i],
  [
    'Science & Tech',
    /\b(ai|llm|models?|developers?|dev|code|coding|program\w*|software|api|open.?source|tech|crypto|web|cloud|data|robot\w*|gpu|linux)\b/i
  ]
];
export const categoryFor = (words: string): Category =>
  HINTS.find(([, hint]) => hint.test(words))?.[0] ?? 'Entertainment';
