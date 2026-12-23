import { lazy } from 'react';
import { startAutopilotCalls } from './engine/autopilot';
import { startCalendar } from './engine/calendar/calendar';
import { startCalls } from './engine/calls/calls';
import { startClocks } from './engine/clock/clocks';
import { startCold } from './engine/cold';
import { startNotes } from './engine/notes/notes';
import { startTextHands } from './engine/hands';
import { startHelping } from './engine/helper';
import { startTexting } from './engine/texting';
import { startSystemScreens } from './ui/system-screens';
import type { AppManifest, ModuleDef } from '@/contracts/module';

const Messages = lazy(() => import('./ui/messages/app'));

const Phone = lazy(() => import('./ui/phone/app'));

const Contacts = lazy(() => import('./ui/contacts/app'));

const Clock = lazy(() => import('./ui/clock/app'));

const Calculator = lazy(() => import('./ui/calculator/app'));

const Calendar = lazy(() => import('./ui/calendar/app'));

const Notes = lazy(() => import('./ui/notes/app'));

const google = (
  category: string,
  rating: number,
  reviews: string,
  downloads: string,
  sizeMb: number,
  summary: string,
  description: string
): AppManifest['store'] => ({
  developer: 'Google LLC',
  category,
  rating,
  reviews,
  downloads,
  sizeMb,
  summary,
  description,
  contentRating: 'Everyone'
});

/** Messages, Phone, Contacts, Calendar, Clock, Calculator, Notes. */
const definition: ModuleDef = {
  id: 'basics',
  apps: [
    {
      id: 'messages',
      name: 'Messages',
      brand: 'messages',
      component: Messages,
      preinstalled: true,
      dock: true,
      store: google(
        'Communication',
        4.4,
        '29M reviews',
        '10B+',
        62,
        'Simple, helpful messaging by Google',
        'Google Messages is the official app for messaging. Text anyone from one place with SMS, MMS and RCS chats.\n\n• See when people are typing and when they have read your message\n• React with any emoji\n• Verification codes are found for you: copy them with one tap\n• Suspected spam is marked, and can be reported and blocked in one step\n• Write a message now and send it later'
      )
    },
    {
      id: 'phone',
      name: 'Phone',
      brand: 'phone',
      component: Phone,
      preinstalled: true,
      dock: true,
      store: google(
        'Communication',
        4.3,
        '21M reviews',
        '5B+',
        24,
        'Caller ID & spam protection',
        'The official phone app helps you easily connect with friends and family and block spam callers.\n\n• Read what the other side says as live captions, or hear it\n• Screen unknown calls before you answer\n• Visual voicemail: read and play messages in any order\n• Block numbers you do not want to hear from\n• Call history with everything that was said'
      )
    },
    {
      id: 'contacts',
      name: 'Contacts',
      brand: 'contacts',
      component: Contacts,
      preinstalled: true,
      store: google(
        'Communication',
        4.3,
        '1.6M reviews',
        '5B+',
        15,
        'Your people, all in one place',
        'Google Contacts keeps everybody you know organized and up to date.\n\n• Call, text, mail or open the social profile of a person from one page\n• Labels and favorites\n• Birthdays you do not want to miss\n• Find and merge duplicates\n• Import and export contact files'
      )
    },
    {
      id: 'clock',
      name: 'Clock',
      brand: 'clock',
      component: Clock,
      preinstalled: true,
      store: google(
        'Tools',
        4.4,
        '1.6M reviews',
        '5B+',
        11,
        'The official Clock app',
        'Clock combines all of the functionality you need into one simple, beautiful package.\n\n• Alarms for once, for a date or for the days of the week\n• Timers, as many at once as you like\n• A stopwatch with laps\n• The time and the weather in cities around the world\n• A bedtime schedule and sleep sounds'
      )
    },
    {
      id: 'calculator',
      name: 'Calculator',
      brand: 'calculator',
      component: Calculator,
      preinstalled: true,
      store: google(
        'Tools',
        4.5,
        '1.3M reviews',
        '1B+',
        4,
        'Simple calculator for everyday math',
        'Calculator provides simple and advanced mathematical functions in a beautifully designed app.\n\n• Basic calculations such as addition, subtraction, multiplication and division\n• Scientific operations such as trigonometric, logarithmic and exponential functions\n• Exact results: 0.1 + 0.2 is 0.3\n• A history of everything you worked out'
      )
    },
    {
      id: 'calendar',
      name: 'Calendar',
      brand: 'calendar',
      component: Calendar,
      preinstalled: true,
      store: google(
        'Productivity',
        4.3,
        '3.1M reviews',
        '10B+',
        34,
        'Easier time management and scheduling',
        'Get the official Google Calendar app to save time and make the most of every day.\n\n• Different ways to view your calendar: switch quickly between month, week and day view\n• Tasks: create and manage your to-dos next to your events\n• Invite people from your contacts and see who comes\n• Public holidays of your country and birthdays of your contacts'
      )
    },
    {
      id: 'notes',
      name: 'Keep Notes',
      brand: 'notes',
      component: Notes,
      preinstalled: true,
      store: google(
        'Productivity',
        4.2,
        '2.1M reviews',
        '1B+',
        18,
        'Capture notes, share them with others, and more',
        'Quickly capture what’s on your mind and be reminded later at the right time.\n\n• Add notes, lists, pictures and drawings to Google Keep\n• Color and add labels to notes to quickly organize\n• Need to remember to finish something on your to-do list? Set a reminder on the note\n• Pin what matters, archive what is done'
      )
    }
  ],
  sites: [
    {
      hosts: ['messages.google.com'],
      title: 'Messages for web',
      brand: 'messages',
      component: Messages,
      appId: 'messages'
    },
    {
      hosts: ['contacts.google.com'],
      title: 'Google Contacts',
      brand: 'contacts',
      component: Contacts,
      appId: 'contacts'
    },
    {
      hosts: ['calendar.google.com'],
      title: 'Google Calendar',
      brand: 'calendar',
      component: Calendar,
      appId: 'calendar'
    },
    {
      hosts: ['keep.google.com'],
      title: 'Google Keep',
      brand: 'notes',
      component: Notes,
      appId: 'notes'
    }
  ],
  start: () => [
    ...startTexting(),
    startHelping(),
    ...startTextHands(),
    ...startCalls(),
    ...startAutopilotCalls(),
    startCold(),
    ...startCalendar(),
    ...startClocks(),
    ...startNotes(),
    ...startSystemScreens()
  ]
};

export default definition;
