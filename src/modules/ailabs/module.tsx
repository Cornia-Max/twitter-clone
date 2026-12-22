import { lazy } from 'react';
import { catchUp, start, ticks } from './engine';
import type { ModuleDef } from '@/contracts/module';

const Claude = lazy(() => import('./ui/claude'));
const ChatGpt = lazy(() => import('./ui/chatgpt'));
const Gemini = lazy(() => import('./ui/gemini'));
const Grok = lazy(() => import('./ui/grok'));
const Lab = lazy(() => import('./ui/inside'));
const Arena = lazy(() => import('./ui/arena'));
const ClaudeConsole = lazy(() => import('./ui/console/anthropic'));
const OpenAiPlatform = lazy(() => import('./ui/console/openai'));
const AiStudio = lazy(() => import('./ui/console/google'));
const ClaudeStatus = lazy(() => import('./ui/status/claude'));
const OpenAiStatus = lazy(() => import('./ui/status/openai'));
const XaiStatus = lazy(() => import('./ui/status/x'));

const SIMULATED = 'In this world its answers are written by Claude.';

/** The AI race, and what the labs sell themselves: chat apps, developer consoles, status pages and the arena. */
const definition: ModuleDef = {
  id: 'ailabs',
  apps: [
    {
      id: 'claude',
      name: 'Claude',
      brand: 'claude',
      component: Claude,
      home: '/new',
      preinstalled: true,
      store: {
        developer: 'Anthropic PBC',
        category: 'Productivity',
        rating: 4.7,
        reviews: '1.11M',
        downloads: '100M+',
        sizeMb: 34,
        summary: 'Chat with AI: Your smart writing assistant, AI generator, and coding partner.',
        description:
          'Claude is an AI assistant by Anthropic. Chat, write, code and learn with it, add files and photos, search the web, keep work together in projects, and open what it makes next to the chat as artifacts.'
      }
    },
    {
      id: 'chatgpt',
      name: 'ChatGPT',
      brand: 'chatgpt',
      component: ChatGpt,
      home: '/',
      store: {
        developer: 'OpenAI',
        category: 'Productivity',
        rating: 4.8,
        reviews: '72.7M',
        downloads: '1B+',
        sizeMb: 47,
        summary: 'Your AI assistant for writing, search, image generation, and more',
        description: `Ask questions, get help with writing and code, create images, work on longer pieces in canvas and keep things together in projects. ${SIMULATED}`
      }
    },
    {
      id: 'gemini',
      name: 'Gemini',
      brand: 'gemini',
      component: Gemini,
      home: '/app',
      preinstalled: true,
      store: {
        developer: 'Google LLC',
        category: 'Productivity',
        rating: 4.6,
        reviews: '55.4M',
        downloads: '1B+',
        sizeMb: 12,
        summary: 'Chat to start writing, planning, creating, learning and more with Google AI',
        description: `The AI assistant from Google. Write, plan, brainstorm, create pictures and get answers from the web. ${SIMULATED}`
      }
    },
    {
      id: 'grok',
      name: 'Grok',
      brand: 'grok',
      component: Grok,
      home: '/',
      store: {
        developer: 'xAI',
        category: 'Productivity',
        rating: 4.9,
        reviews: '4.31M',
        downloads: '100M+',
        sizeMb: 58,
        summary: 'Answer any question & generate striking images.',
        description: `Grok answers questions with what is new on the web, makes images and builds small apps. ${SIMULATED}`
      }
    },
    {
      // The inside of a lab, for whoever is at its head. Opened from the chat apps, the Company app and notifications.
      id: 'lab',
      name: 'Lab',
      brand: 'mirrorworld',
      component: Lab,
      home: '/',
      preinstalled: true,
      hidden: true
    }
  ],
  sites: [
    { hosts: ['claude.ai'], title: 'Claude', brand: 'claude', component: Claude, appId: 'claude' },
    {
      hosts: ['chatgpt.com', 'chat.openai.com'],
      title: 'ChatGPT',
      brand: 'chatgpt',
      component: ChatGpt,
      appId: 'chatgpt'
    },
    {
      hosts: ['gemini.google.com'],
      title: 'Google Gemini',
      brand: 'gemini',
      component: Gemini,
      appId: 'gemini'
    },
    { hosts: ['grok.com'], title: 'Grok', brand: 'grok', component: Grok, appId: 'grok' },
    { hosts: ['lmarena.ai', 'arena.ai'], title: 'Arena', brand: 'lmarena', component: Arena },
    {
      hosts: ['platform.claude.com', 'console.anthropic.com'],
      title: 'Claude Console',
      brand: 'claude',
      component: ClaudeConsole
    },
    { hosts: ['platform.openai.com'], title: 'OpenAI Platform', brand: 'openai', component: OpenAiPlatform },
    { hosts: ['aistudio.google.com'], title: 'Google AI Studio', brand: 'gemini', component: AiStudio },
    {
      hosts: ['status.claude.com', 'status.anthropic.com'],
      title: 'Claude Status',
      brand: 'claude',
      component: ClaudeStatus
    },
    { hosts: ['status.openai.com'], title: 'OpenAI Status', brand: 'openai', component: OpenAiStatus },
    { hosts: ['status.x.ai'], title: 'xAI Status', brand: 'grok', component: XaiStatus }
  ],
  start,
  ticks,
  catchUp
};

export default definition;
