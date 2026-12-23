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

  it('runs the programs that share their name with a shell builtin', async () => {
    const { $ } = testShell({ user: 'shadeform' });
    expect(await $('sudo -n true && echo SUDO-OK')).toEqual({ out: 'SUDO-OK\n', err: '', status: 0 });
    expect((await $('sudo false; echo $?')).out).toBe('1\n');
    expect((await $('sudo echo hi there')).out).toBe('hi there\n');
    expect((await $(`sudo printf '%s-%03d\\n' a 7`)).out).toBe('a-007\n');
    expect(
      (await $('cd /tmp && sudo pwd; sudo test -d /etc && echo yes; sudo [ 1 -gt 2 ] || echo no')).out
    ).toBe('/tmp\nyes\nno\n');
    expect((await $('which true echo test; ls /bin/true')).out).toBe(
      '/usr/bin/true\n/usr/bin/echo\n/usr/bin/test\n/bin/true\n'
    );
    expect(
      (await $('timeout 5 true; echo $?; env X=1 echo a; nohup true; echo b | xargs -I{} echo {}{}')).out
    ).toBe('0\na\nbb\n');
    expect((await $('sudo -u nobody true')).status).toBe(0);
    expect((await $('sudo -u ghost true')).status).toBe(1);
  });
});

describe('a full disk', () => {
  it('takes what fits, refuses the rest, and has room again after rm', async () => {
    const { $ } = testShell();
    const full = await $('dd if=/dev/zero of=/root/big bs=1M count=900000');
    expect(full.status).toBe(1);
    expect(full.err).toContain("dd: error writing '/root/big': No space left on device\n");
    expect((await $('df -h /root')).out).toContain(' 100% /');
    expect(await $('echo more > /root/note')).toMatchObject({
      err: expect.stringContaining('No space left on device'),
      status: 1
    });
    await $('rm /root/big');
    expect((await $('echo more > /root/note; cat /root/note')).out).toBe('more\n');
  });
});

describe('processes of a script', () => {
  it('finds and ends the children of one process', async () => {
    const { $ } = testShell();
    await $(`printf 'sleep 30\\necho "child ended with $?"\\n' > /tmp/parent.sh`);
    const { out } = await $(
      'bash /tmp/parent.sh & p=$!; until pgrep -P $p sleep > /dev/null; do sleep 0.05; done; pgrep -P $p sleep | wc -l; ps -o ppid= -p $(pgrep -P $p) | tr -d " " | grep -cx $p; pkill -P $p; wait $p; echo $?'
    );
    expect(out).toBe('1\n1\nchild ended with 143\n0\n');
  });

  it('ends one program of a line, not the line', async () => {
    const { $ } = testShell();
    const { out, status } = await $('(sleep 0.2; pkill -f "sleep 40") & sleep 40; echo "rc $?"; echo on');
    expect(out).toBe('rc 143\non\n');
    expect(status).toBe(0);
  });
});
