import type { ServerChannelKind } from './types';

/** Rooms only: what is said in them is up to the people. */
export interface TemplateChannel {
  name: string;
  kind?: ServerChannelKind;
  topic?: string;
  /** Only staff can write. */
  readOnly?: boolean;
  slowmodeSec?: number;
  /** Forums. */
  tags?: string[];
}
export interface Template {
  id: string;
  title: string;
  emoji: string;
  groups: { name?: string; channels: TemplateChannel[] }[];
}

const voice = (name: string): TemplateChannel => ({ name, kind: 'voice' });
const text = (name: string, topic?: string): TemplateChannel => ({ name, topic });

export const BLANK: Template = {
  id: 'blank',
  title: 'Create My Own',
  emoji: '🌍',
  groups: [
    { name: 'Text Channels', channels: [text('general')] },
    { name: 'Voice Channels', channels: [voice('General')] }
  ]
};

/** The choices of Discord's "Create Your Server" dialog. */
export const TEMPLATES: Template[] = [
  {
    id: 'gaming',
    title: 'Gaming',
    emoji: '🎮',
    groups: [
      { name: 'Text Channels', channels: [text('general'), text('clips-and-highlights')] },
      { name: 'Voice Channels', channels: [voice('Lobby'), voice('Gaming')] }
    ]
  },
  {
    id: 'friends',
    title: 'Friends',
    emoji: '💞',
    groups: [
      { name: 'Text Channels', channels: [text('general'), text('game'), text('music')] },
      { name: 'Voice Channels', channels: [voice('Lounge'), voice('Stream Room')] }
    ]
  },
  {
    id: 'study',
    title: 'Study Group',
    emoji: '🍎',
    groups: [
      { name: 'Information', channels: [text('welcome-and-rules'), text('notes-resources')] },
      {
        name: 'Text Channels',
        channels: [text('general'), text('homework-help'), text('session-planning'), text('off-topic')]
      },
      { name: 'Voice Channels', channels: [voice('Lounge'), voice('Study Room 1'), voice('Study Room 2')] }
    ]
  },
  {
    id: 'school',
    title: 'School Club',
    emoji: '🎒',
    groups: [
      {
        name: 'Information',
        channels: [text('welcome-and-rules'), text('announcements'), text('resources')]
      },
      { name: 'Text Channels', channels: [text('general'), text('meeting-plans'), text('off-topic')] },
      {
        name: 'Voice Channels',
        channels: [voice('Lounge'), voice('Meeting Room 1'), voice('Meeting Room 2')]
      }
    ]
  },
  {
    id: 'local',
    title: 'Local Community',
    emoji: '🏘️',
    groups: [
      {
        name: 'Information',
        channels: [text('welcome-and-rules'), text('announcements'), text('resources')]
      },
      {
        name: 'Text Channels',
        channels: [text('general'), text('events'), text('introductions'), text('off-topic')]
      },
      { name: 'Voice Channels', channels: [voice('Lounge'), voice('Meeting Room')] }
    ]
  },
  {
    id: 'creators',
    title: 'Artists & Creators',
    emoji: '🎨',
    groups: [
      { name: 'Information', channels: [text('welcome-and-rules'), text('announcements')] },
      { name: 'Text Channels', channels: [text('general'), text('showcase'), text('ideas-and-feedback')] },
      { name: 'Voice Channels', channels: [voice('Lounge'), voice('Community Hangout')] }
    ]
  }
];

export const COMPANY: Template = {
  id: 'company',
  title: 'Company',
  emoji: '💼',
  groups: [
    {
      channels: [
        { name: 'announcements', kind: 'announcement', topic: 'Company-wide news', readOnly: true },
        text('general', 'Everything that concerns everyone'),
        text('random', 'Not work')
      ]
    },
    {
      name: 'Work',
      channels: [
        text('engineering', 'Product, code, reviews'),
        text('research', 'Data, training runs, evals'),
        text('infra', 'Servers, deploys, incidents'),
        text('growth', 'Marketing, sales, support'),
        text('standup', 'What you did, what is next, what is in the way')
      ]
    },
    { name: 'Voice', channels: [voice('Lounge'), voice('Meeting Room')] }
  ]
};
/** Which of those a kind of work belongs in. */
export function workChannel(skillOrDepartment: string): string {
  const key = skillOrDepartment.toLowerCase();
  if (/research|\bml\b|data|model/.test(key)) return 'research';
  if (/infra|ops|sre|platform/.test(key)) return 'infra';
  if (/front|back|engineer|design|product|software|web/.test(key)) return 'engineering';
  if (/sales|market|support|growth|success|community/.test(key)) return 'growth';
  return 'general';
}
