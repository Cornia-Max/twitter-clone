import { clock } from '@/kernel/clock';
import { os } from '@/os/api';
import { PREFIX } from './config';

export const VERSION = '0.118.3';

const DOCS = {
  Termux: 'termux-app',
  'Termux:API': 'termux-api',
  'Termux:Boot': 'termux-boot',
  'Termux:Float': 'termux-float',
  'Termux:Styling': 'termux-styling',
  'Termux:Tasker': 'termux-tasker',
  'Termux:Widget': 'termux-widget',
  'termux-packages': 'termux-packages'
};
export const WIKI = 'https://wiki.termux.com';

const property = (label: string, value: string | number | boolean): string => `**${label}**: \`${value}\`  `;
const links = (suffix: string): string =>
  Object.entries(DOCS)
    .map(([name, repo]) => `[${name}](https://github.com/termux/${repo}${suffix})  `)
    .join('\n');

const appInfo = (): string =>
  [
    '## Termux App Info\n',
    property('APP_NAME', 'Termux'),
    property('PACKAGE_NAME', 'com.termux'),
    property('VERSION_NAME', VERSION),
    property('VERSION_CODE', 1002),
    property('TARGET_SDK', 28),
    property('IS_DEBUGGABLE_BUILD', false),
    property('TERMUX_APP_PACKAGE_MANAGER', 'apt'),
    property('TERMUX_APP_PACKAGE_VARIANT', 'apt-android-7'),
    property('APK_RELEASE', 'F-Droid'),
    property('FILES_DIR', '/data/user/0/com.termux/files')
  ].join('\n');

const deviceInfo = (): string =>
  [
    '## Device Info\n\n### Software\n',
    property('SDK_INT', 36),
    property('RELEASE', 16),
    property('TYPE', 'user'),
    property('TAGS', 'release-keys'),
    '\n### Hardware\n',
    property('MODEL', 'Mirrorworld, a simulated phone'),
    property('SUPPORTED_ABIS', 'arm64-v8a')
  ].join('\n');

const contacts = `### Email

[termuxreports@groups.io](mailto:termuxreports@groups.io)

### Reddit

[r/termux](https://www.reddit.com/r/termux)`;

const debugInfo = (): string =>
  [
    '## Termux Debug Info\n',
    property('PREFIX', PREFIX),
    property('INSTALLED_APPS', os.get().installed.length),
    property('ONLINE', os.get().quick.wifi || !os.get().quick.airplane)
  ].join('\n');

export const aboutText = (): string =>
  [
    appInfo(),
    deviceInfo(),
    `## Important Links

### GitHub

${links('')}

${contacts}

### Wiki

[Termux Wiki](${WIKI})  
[Termux](https://github.com/termux/termux-app/wiki)  
[termux-packages](https://github.com/termux/termux-packages/wiki)`
  ].join('\n\n---\n\n');

export function issueText(transcript: string, debug: boolean): string {
  const at = new Date(clock.now()).toISOString().replace('T', ' ').replace('Z', '.UTC');
  // A longer fence than any in the text keeps the transcript in one block.
  const fence = '`'.repeat(Math.max(3, ...[...transcript.matchAll(/`+/g)].map(([run]) => run.length + 1)));
  return [
    `## Report Info\n\n${property('User Action', 'report issue from transcript')}\n${property('Sender', 'TermuxActivity')}\n${property('Report Timestamp', at)}`,
    `## Transcript\n\n${fence}\n${transcript}\n${fence}`,
    appInfo(),
    deviceInfo(),
    ...(debug ? [debugInfo()] : []),
    `## Where To Report An Issue

If you think this report should be shared with the developers, send it to one of the places below. Check it for private information first.

${contacts}

### GitHub Issues for Termux apps

${links('/issues')}`
  ].join('\n\n---\n\n');
}
