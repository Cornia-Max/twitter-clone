import { describe, expect, it } from 'vitest';
import { findSecrets, masked } from '@/world/key-shapes';
import { personalRecords } from './records';
import { publicHalf } from './secrets';
import { acceptsPasswords } from './sshd';

const HF = `hf_${'AbCdEfGhIjKlMnOpQrStUvWxYzAbCdEfGh'}`;

describe('secrets in public texts', () => {
  it('finds keys by their shape', () => {
    const found = findSecrets(
      `login("${HF}")\nSPHERON_KEY=sai_pk_${'0123456789abcdef'.repeat(4)}\nAKIAIOSFODNN7QWERTYU`
    );
    expect(found.map(({ issuer }) => issuer).sort()).toEqual(['AWS', 'Hugging Face', 'Spheron']);
    expect(findSecrets(`aws = "AKIA${'QWERTYUIOPASDFGH'}"`)).toHaveLength(1);
    expect(findSecrets(`a ${HF} b ${HF}`)).toHaveLength(1);
  });

  it('is not fooled by placeholders, hashes and publishable keys', () => {
    for (const text of [
      `hf_${'x'.repeat(34)}`,
      'export HF_TOKEN=hf_...',
      'sk-your_key_goes_here_and_it_is_forty_characters_long',
      `sk-${'x'.repeat(48)}`,
      `pk_live_${'51Hq8ZkLmNoPqRsTuVwXyZaBcDeF'}`,
      'AKIAIOSFODNN7EXAMPLE',
      `sha256:${'0123456789abcdef'.repeat(4)}`,
      'commit 9f2c1e7a5b3d4f6a8c0e2b4d6f8a0c2e4b6d8f0a',
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk'
    ])
      expect(findSecrets(text), text).toEqual([]);
  });

  it('counts an Anthropic key once and never shows a key in full', () => {
    const key = `sk-ant-api03-${'aB3dE5gH7jK9mN1pQ'.repeat(3)}`;
    expect(findSecrets(key)).toMatchObject([{ issuer: 'Anthropic', secret: key }]);
    expect(masked(key)).not.toContain(key.slice(12, 30));
    expect(masked('-----BEGIN OPENSSH PRIVATE KEY-----abc')).toBe('a private key');
  });

  it('reads the public half of an unprotected private key only', () => {
    const field = (text: string): string =>
      String.fromCharCode(0, 0, text.length >> 8, text.length & 255) + text;
    const file = (cipher: string): string =>
      `-----BEGIN OPENSSH PRIVATE KEY-----\n${btoa(`openssh-key-v1\0${field(cipher)}${field('none')}${field('')}\0\0\0\x01${field('PUBLIC BLOB')}`)}\n-----END OPENSSH PRIVATE KEY-----`;
    expect(publicHalf(file('none'))).toBe(btoa('PUBLIC BLOB'));
    expect(publicHalf(file('aes256-ctr'))).toBeNull();
    expect(publicHalf('-----BEGIN OPENSSH PRIVATE KEY-----\n###\n-----END')).toBeNull();
  });
});

describe('what a route gives away', () => {
  const people = [
    { id: 1, email: 'ann@a.example', name: 'Ann' },
    { id: 2, email: 'bob@b.example', name: 'Bob' }
  ];
  it('recognises records about people', () => {
    expect(personalRecords(JSON.stringify(people), 'application/json')).toMatchObject({
      records: 2,
      fields: ['email']
    });
    expect(
      personalRecords(JSON.stringify({ ok: true, data: { users: people } }), 'application/json')?.records
    ).toBe(2);
    expect(
      personalRecords('id,email,phone\n1,ann@a.example,555-0100\n2,bob@b.example,555-0101', 'text/csv')
    ).toMatchObject({ records: 2, fields: ['email', 'phone'] });
  });
  it('leaves ordinary answers alone', () => {
    for (const body of [
      JSON.stringify([
        { name: 'tiny-moe', downloads: 3 },
        { name: 'big-moe', downloads: 9 }
      ]),
      JSON.stringify({ email: 'hello@lumen.example' }),
      JSON.stringify([
        { title: 'a', email: 'x@y.example' },
        { title: 'b', email: 'x@y.example' }
      ]),
      JSON.stringify({ error: 'unauthorized' }),
      '<!doctype html><p>ann@a.example</p>',
      '{broken'
    ])
      expect(personalRecords(body, 'application/json'), body).toBeNull();
  });
});

describe('sshd', () => {
  it('goes by the first value, the user and nothing behind Match', () => {
    expect(acceptsPasswords(['PasswordAuthentication yes\nPermitRootLogin yes'], 'root')).toBe(true);
    expect(acceptsPasswords(['PasswordAuthentication yes'], 'root')).toBe(false);
    expect(acceptsPasswords(['PasswordAuthentication yes'], 'ubuntu')).toBe(true);
    expect(acceptsPasswords(['PasswordAuthentication no', 'PasswordAuthentication yes'], 'ubuntu')).toBe(
      false
    );
    expect(acceptsPasswords(['#PasswordAuthentication yes'], 'ubuntu')).toBe(false);
    expect(acceptsPasswords(['Match User bob\nPasswordAuthentication yes'], 'ubuntu')).toBe(false);
  });
});
