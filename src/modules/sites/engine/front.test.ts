import { describe, expect, it, vi } from 'vitest';
import { frontFrom, saidBy, saidInSearch, sloganIn } from './front';

vi.mock('@/mirror', () => ({ mirror: {} }));

const HEAD = `<html><head><title>Acme - Clouds for everybody</title>
<meta name="description" content="GPUs in 30 seconds.">
<meta property="og:image" content="/share.png">
<meta name="theme-color" content="#5d29f0">
<link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="icon" type="image/svg+xml" href="/mark.svg">
</head><body><nav><a href="/pricing">Pricing</a><a href="https://other.dev/x">Other</a><a href="/docs">Docs</a></nav>
<script>document.title='evil'</script></body></html>`;

describe('a front page for a site that cannot be shown', () => {
  it('takes what the site says about itself', () => {
    const said = saidBy(HEAD, 'https://acme.dev/');
    expect(said).toMatchObject({
      title: 'Acme - Clouds for everybody',
      description: 'GPUs in 30 seconds.',
      image: 'https://acme.dev/share.png',
      icon: 'https://acme.dev/mark.svg',
      color: '#5d29f0'
    });
    expect(said.menu).toEqual([
      { text: 'Pricing', url: 'https://acme.dev/pricing' },
      { text: 'Docs', url: 'https://acme.dev/docs' }
    ]);
  });

  it('finds the slogan next to the name', () => {
    expect(sloganIn('Acme - Clouds for everybody', 'Acme')).toBe('Clouds for everybody');
    expect(sloganIn('Home | Acme', 'Acme')).toBe('');
  });

  it('quotes a search engine where the site turns visitors away, but no stranger for a star', () => {
    const hits = [
      { url: 'https://news.dev/acme', title: 'About Acme', snippet: 'Acme did it again.' },
      {
        url: 'https://www.acme.dev/',
        title: 'Acme University',
        snippet: 'We teach. We do research. And we also ...'
      }
    ];
    expect(saidInSearch(hits, 'acme.dev')).toEqual({
      title: 'Acme University',
      description: 'We teach. We do research.',
      menu: []
    });
    expect(saidInSearch(hits, 'acme.dev', 'Some Star')).toBeUndefined();
    expect(saidInSearch(hits, 'other.dev')).toBeUndefined();
  });

  it('says nothing that nobody said, and lets nothing of it run', () => {
    const front = frontFrom(
      {
        host: 'acme.dev',
        name: 'Acme',
        said: { title: 'Acme - <script>a()</script>', description: 'GPUs "now".', menu: [], color: 'red;x' },
        dark: false,
        onColor: '#fff',
        color: 'url(http://evil.test)'
      },
      Date.UTC(2026, 11, 22)
    );
    expect(front.main).not.toContain('<script>');
    expect(front.css).not.toContain('evil');
    expect(front.main).not.toContain('About Acme');
    expect(front.footer).toContain('2026 Acme');
  });

  it('lets a star say who they are where their site says nothing', () => {
    const { main } = frontFrom(
      {
        host: 'star.dev',
        name: 'Star',
        own: { bio: 'I build wells.', url: 'https://x.com/star', handle: 'star' },
        dark: false,
        onColor: '#fff'
      },
      0
    );
    expect(main).toContain('<p>I build wells.</p>');
    expect(main).toContain('<a class="go" href="https://x.com/star">@star</a>');
  });
});
