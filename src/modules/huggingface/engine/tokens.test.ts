import { beforeEach, describe, expect, it } from 'vitest';
import { canWrite, createToken, looksLikeToken, refreshToken, revokeToken, tokensOf, verify } from './tokens';
import { findSecrets } from './secrets';
import { hub } from './state';

beforeEach(() => hub.reset());

describe('access tokens', () => {
  it('has the real shape, works, and is not kept', () => {
    const { token } = createToken({ owner: 'ada', name: 'laptop', role: 'write' });
    expect(token).toMatch(/^hf_[A-Za-z]{34}$/);
    expect(looksLikeToken(` ${token} `)).toBe(true);
    expect(verify(token)).toMatchObject({ owner: 'ada', role: 'write', name: 'laptop' });
    expect(JSON.stringify(hub.get())).not.toContain(token);
  });

  it('stops working when deleted, refreshed or leaked', () => {
    const { token, record } = createToken({ owner: 'ada', name: 'ci', role: 'read' });
    const next = refreshToken(record.id);
    expect(verify(token)).toBeNull();
    expect(next && verify(next)?.name).toBe('ci');
    revokeToken(tokensOf('ada')[0].id, 'leaked');
    expect(next && verify(next)).toBeNull();
    expect(tokensOf('ada')).toHaveLength(1);
    expect(verify('hf_nonsense')).toBeNull();
  });

  it('knows who may push', () => {
    const make = (role: 'read' | 'write' | 'fine-grained', scopes?: string[]) =>
      canWrite(createToken({ owner: 'a', name: 'x', role, scopes }).record);
    expect([make('read'), make('write'), make('fine-grained'), make('fine-grained', ['repo.write'])]).toEqual(
      [false, true, false, true]
    );
  });
});

describe('secret scan', () => {
  it('finds credentials and leaves prose alone', () => {
    const { token } = createToken({ owner: 'ada', name: 'oops', role: 'write' });
    const text = `HF_TOKEN="${token}"\nkey = 'AKIAIOSFODNN7EXAMPLE'\nsk-short hf_hub_download`;
    expect(findSecrets(text)).toEqual([
      { issuer: 'Hugging Face', secret: token },
      { issuer: 'AWS', secret: 'AKIAIOSFODNN7EXAMPLE' }
    ]);
    expect(findSecrets('Use `hf_hub_download` and hf_token="hf_xxx"')).toEqual([]);
  });
});
