const PREFIX = '/data/data/com.termux/files/usr';

/** /usr/etc/bash.bashrc: how Termux sets bash up before the player's own ~/.bashrc. */
const BASHRC = `# System-wide settings for interactive bash in Termux.
# Put your own into ~/.bashrc, which is read after this file.

# Keep the history of every session, let a line with a history expansion be
# checked before it runs, and forget repeated lines and those starting with a space.
shopt -s histappend
shopt -s histverify
export HISTCONTROL=ignoreboth

# Only the last two directories are shown in the prompt.
PROMPT_DIRTRIM=2
if [[ "$PS1" == '\\s-\\v\\$ ' ]]; then
	PS1='\\[\\e[0;32m\\]\\w\\[\\e[0m\\] \\[\\e[0;97m\\]\\$\\[\\e[0m\\] '
fi
`;

/** ~/.termux/termux.properties: every setting the app knows, switched off, with what it does. */
const PROPERTIES = `### Settings of the Termux app, in the format of a Java properties file.
### Remove the '#' in front of a line to use it, save the file and run
### 'termux-reload-settings'. A few only take effect after the app has been
### stopped. More about each of them: https://wiki.termux.com/wiki/Terminal_Settings

###############
# General
###############

### Let other apps run commands in Termux. Off by default, since such an app
### can then do everything you can do here.
# allow-external-apps = true

### Where new sessions start.
# default-working-directory = /data/data/com.termux/files/home

### No message with the session's name when switching to another one.
# disable-terminal-session-change-toast = true

### Start without the on-screen keyboard.
# hide-soft-keyboard-on-startup = true

### KEYBOARD in the drawer switches the on-screen keyboard off instead of hiding it.
# soft-keyboard-toggle-behaviour = enable/disable

### Lines kept for scrolling back, up to 50000.
# terminal-transcript-rows = 2000

### Volume keys change the volume instead of standing in for CTRL and FN.
# volume-keys = volume

###############
# Cursor
###############

### Milliseconds between blinks, 100 to 2000; 0 for a steady cursor.
# terminal-cursor-blink-rate = 0

### block, bar or underline
# terminal-cursor-style = block

###############
# Extra keys
###############

### Symbols on the keys: default, arrows-only, arrows-all, all or none.
# extra-keys-style = default

### Write the labels in capital letters.
# extra-keys-text-all-caps = true

### The two rows you see when nothing is set here:
# extra-keys = [['ESC','/','-','HOME','UP','END','PGUP'], \\
#               ['TAB','CTRL','ALT','LEFT','DOWN','RIGHT','PGDN']]

### A key can have a second one, reached by swiping up on it, and can type a
### whole sequence:
# extra-keys = [[ \\
#   {key: ESC, popup: {macro: "CTRL c", display: "stop"}}, \\
#   TAB, CTRL, ALT, \\
#   {key: '-', popup: '|'}, \\
#   {key: LEFT, popup: HOME}, \\
#   {key: DOWN, popup: PGDN}, \\
#   {key: UP, popup: PGUP}, \\
#   {key: RIGHT, popup: END} \\
# ]]

###############
# Colors
###############

### Dark drawer and dialogs: true, false or system.
# night-mode = system

###############
# Hardware keyboard
###############

### Ignore the shortcuts below.
# disable-hardware-keyboard-shortcuts = true

# shortcut.create-session = ctrl + t
# shortcut.next-session = ctrl + 2
# shortcut.previous-session = ctrl + 1
# shortcut.rename-session = ctrl + n

###############
# Bell
###############

### What the bell character does: vibrate, beep or ignore.
# bell-character = vibrate

###############
# Back key
###############

### back hides the keyboard or leaves the app, escape sends the Escape key.
# back-key = back

###############
# Margin
###############

# terminal-margin-horizontal = 3
# terminal-margin-vertical = 0
`;

/** Real files of a fresh installation; null makes a directory. */
export function termuxFiles(home: string): Record<string, string | null> {
  return {
    [home]: null,
    [`${home}/.termux/termux.properties`]: PROPERTIES,
    [`${PREFIX}/tmp`]: null,
    [`${PREFIX}/etc/bash.bashrc`]: BASHRC,
    [`${PREFIX}/etc/apt/sources.list`]: 'deb https://packages-cf.termux.dev/apt/termux-main/ stable main\n',
    '/data/data/com.termux/cache/apt': null
  };
}

const bold = (text: string): string => `\x1b[1m${text}\x1b[0m`;
const link = (url: string): string => `\x1b[4m${url}\x1b[0m`;

/** What a login prints; a wide window has room for a picture beside it. */
export function motd(cols: number, version: string): string {
  const facts = [
    bold('Welcome to Termux!'),
    '',
    `${bold('Docs:')}      ${link('https://termux.dev/docs')}`,
    `${bold('Donate:')}    ${link('https://termux.dev/donate')}`,
    `${bold('Community:')} ${link('https://termux.dev/community')}`,
    '',
    `${bold('Termux version:')} ${version}`
  ];
  const more = [
    bold('Working with packages:'),
    `${bold('Search:')}  pkg search <query>`,
    `${bold('Install:')} pkg install <package>`,
    `${bold('Upgrade:')} pkg upgrade`,
    '',
    bold('Subscribing to additional repos:'),
    `${bold('Root:')} pkg install root-repo`,
    `${bold('X11:')}  pkg install x11-repo`,
    '',
    'For fixing any repository issues,',
    "try 'termux-change-repo' command.",
    '',
    `Report issues at ${link('https://termux.dev/issues')}`
  ];
  if (cols <= 60) return `\n${[...facts, '', ...more].join('\n')}\n\n`;
  // A window with a prompt in it, sixteen columns wide.
  const picture = [
    '################',
    '#              #',
    '#  ##          #',
    '#    ##        #',
    '#  ##    ####  #',
    '#              #',
    '################'
  ];
  const drawn = picture.map((row) => row.replace(/#+/g, (run) => `\x1b[47m${' '.repeat(run.length)}\x1b[0m`));
  return `\n${facts.map((fact, i) => ` ${drawn[i]}  ${fact}`.trimEnd()).join('\n')}\n\n${more.map((l) => (l ? ' '.repeat(19) + l : '')).join('\n')}\n\n`;
}
