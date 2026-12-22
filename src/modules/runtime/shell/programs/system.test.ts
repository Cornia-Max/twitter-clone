import { describe, expect, it } from 'vitest';
import { testShell } from '../harness';

describe('sudo', () => {
  it('runs one command as root and gives the login user back', async () => {
    const { $ } = testShell({ user: 'ubuntu' });
    expect((await $('sudo whoami; whoami')).out).toBe('root\nubuntu\n');
    expect((await $('sudo id -u; id -u')).out).toBe('0\n1000\n');
    expect((await $(`sudo sh -c 'echo $HOME $SUDO_USER $UID'`)).out).toBe('/root ubuntu 0\n');
    expect((await $('sudo -u ubuntu whoami')).out).toBe('ubuntu\n');
    expect((await $('sudo nothing-here')).err).toContain('sudo: nothing-here: command not found');
  });
});
