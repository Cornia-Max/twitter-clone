import {
  AccountHome,
  AccountInformation,
  ChangePassword,
  Deactivate,
  Archive,
  Username,
  Contact,
  Sessions
} from './account';
import { About, Accessibility, Autoplay, Display, Languages } from './display';
import { NotificationFilters, NotificationHome, NotificationPreferences } from './notifications';
import { Audience, Blocked, Interests, MuteAndBlock, Muted, MutedWords, PrivacyHome } from './privacy';
import { AccessHome, Delegates, TwoFactor } from './security';
import { MonetizationHome } from './monetization';
import { DmRules } from '../../messages/settings';
import { PlanPanel } from '../../premium';
import type { ComponentType } from 'react';

export interface SettingsScreen {
  title: string;
  text?: string;
  /** Other words somebody may search for. */
  words?: string;
  body: ComponentType;
}

/** Every settings page by the path after /settings/. */
export const SCREENS: Record<string, SettingsScreen> = {
  account: {
    title: 'Your account',
    text: 'See information about your account, download an archive of your data, or learn about your account deactivation options',
    body: AccountHome
  },
  'account/information': {
    title: 'Account information',
    words: 'username email phone birthday country',
    body: AccountInformation
  },
  'account/username': { title: 'Change username', words: 'handle', body: Username },
  'account/phone': { title: 'Change phone', body: Contact.Phone },
  'account/email': { title: 'Change email', body: Contact.Email },
  'account/password': { title: 'Change your password', body: ChangePassword },
  'account/archive': { title: 'Download an archive of your data', words: 'export backup', body: Archive },
  'account/deactivate': { title: 'Deactivate your account', words: 'delete close leave', body: Deactivate },
  monetization: {
    title: 'Monetization',
    text: 'See how you can make money on X and manage your options.',
    words: 'earn payout ads creator',
    body: MonetizationHome
  },
  premium: { title: 'Premium', words: 'verified checkmark blue subscription cancel', body: PlanPanel },
  security_and_account_access: {
    title: 'Security and account access',
    text: 'Manage your account’s security and keep track of your account’s usage, including the accounts on this phone.',
    body: AccessHome
  },
  'security_and_account_access/two_factor': {
    title: 'Two-factor authentication',
    words: '2fa code sms security',
    body: TwoFactor
  },
  'security_and_account_access/delegate': {
    title: 'Delegate',
    words: 'team share members post together',
    body: Delegates
  },
  'security_and_account_access/sessions': {
    title: 'Accounts and sessions',
    words: 'log out switch',
    body: Sessions
  },
  privacy_and_safety: {
    title: 'Privacy and safety',
    text: 'Manage what information you see and share on X.',
    body: PrivacyHome
  },
  'privacy_and_safety/audience': {
    title: 'Audience, media and tagging',
    words: 'protect private posts',
    text: 'Manage what information you allow other people on X to see.',
    body: Audience
  },
  'privacy_and_safety/interests': {
    title: 'Interests',
    words: 'topics for you',
    text: 'These interests shape your For you timeline.',
    body: Interests
  },
  'privacy_and_safety/mute_and_block': {
    title: 'Mute and block',
    text: 'Manage the accounts and words that you’ve muted or blocked.',
    body: MuteAndBlock
  },
  'privacy_and_safety/blocked': { title: 'Blocked accounts', body: Blocked },
  'privacy_and_safety/muted': { title: 'Muted accounts', body: Muted },
  'privacy_and_safety/muted_words': { title: 'Muted words', body: MutedWords },
  'privacy_and_safety/direct_messages': {
    title: 'Direct Messages',
    words: 'dm chat read receipts requests',
    body: DmRules
  },
  notifications: {
    title: 'Notifications',
    text: 'Select the kinds of notifications you get about your activities, interests, and recommendations.',
    body: NotificationHome
  },
  'notifications/filters': {
    title: 'Filters',
    words: 'mute quality',
    text: 'Choose the notifications you’d like to see — and those you don’t.',
    body: NotificationFilters
  },
  'notifications/push': {
    title: 'Push notifications',
    words: 'likes reposts replies',
    body: NotificationPreferences
  },
  accessibility_display_and_languages: {
    title: 'Accessibility, display, and languages',
    text: 'Manage how X content is displayed to you.',
    body: Accessibility.Home
  },
  'accessibility_display_and_languages/accessibility': {
    title: 'Accessibility',
    words: 'motion animation',
    body: Accessibility.Motion
  },
  'accessibility_display_and_languages/display': {
    title: 'Display',
    words: 'dark mode colour color font size background theme',
    text: 'Manage your font size, color, and background. These settings affect X in this phone and in its browser.',
    body: Display
  },
  'accessibility_display_and_languages/languages': { title: 'Languages', body: Languages },
  'accessibility_display_and_languages/data': {
    title: 'Autoplay',
    words: 'video data usage',
    body: Autoplay
  },
  about: {
    title: 'Additional resources',
    text: 'Check out other places for helpful information to learn more about X products and services.',
    body: About
  }
};
