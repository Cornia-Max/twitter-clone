import { describe, expect, it } from 'vitest';
import { debianPython, UBUNTU_SERVER } from './debian-python';

describe('packages of Ubuntu in Python', () => {
  it('goes by the names of PyPI and leaves out what cannot be imported', () =>
    expect(
      debianPython({
        'python3-numpy': '1:1.26.4+ds-6ubuntu1',
        'python3-yaml': '6.0.1-2build2',
        'python3-sklearn': '1.4.1.post1+dfsg-1build1',
        'python3-sklearn-lib': '1.4.1.post1+dfsg-1build1',
        'python3-zope.interface': '6.1-1build1',
        'python3-tz': '2024.1-2',
        'python3-distro-info': '1.7ubuntu0.1',
        'python3-venv': '3.12.3-0ubuntu2.1',
        'python3.12-venv': '3.12.3-1ubuntu0.19',
        'python3-dev': '3.12.3-0ubuntu2.1',
        git: '1:2.43.0-1ubuntu7.3'
      })
    ).toEqual({
      numpy: '1.26.4',
      pyyaml: '6.0.1',
      'scikit-learn': '1.4.1.post1',
      'zope-interface': '6.1',
      pytz: '2024.1',
      'distro-info': '1.7'
    }));
  it('knows what every server has', () => {
    const all = debianPython(UBUNTU_SERVER);
    expect(all).toMatchObject({
      requests: '2.31.0',
      jinja2: '3.1.2',
      attrs: '23.2.0',
      cryptography: '41.0.7'
    });
    expect(Object.values(all).every((version) => /^\d[\w.]*$/.test(version))).toBe(true);
    expect(all).not.toHaveProperty('minimal');
  });
});
