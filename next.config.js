/**
 * There is no list of allowed scripts and hosts here, on purpose. Websites the player builds run in sandboxed srcdoc
 * frames, and these inherit this policy: a list strict enough to protect the app would break every inline script,
 * handler and library from elsewhere on those sites. What strangers wrote is kept away by the sandbox instead, which
 * gives each frame an origin of its own.
 */
const policy = ["object-src 'none'", "form-action 'none'", "frame-ancestors 'self'"].join('; ');
const UNUSED = [
  'payment',
  'usb',
  'serial',
  'bluetooth',
  'hid',
  'midi',
  'display-capture',
  'publickey-credentials-get'
];

/** As in src/os/dev.ts. */
const BENCH = process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_BENCH === '1';

/** Settings shows it as the version. Every process of one build reads this file: the first one says when it began. */
process.env.BUILT_AT ||= new Date().toISOString();

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  env: { BUILT_AT: process.env.BUILT_AT },
  poweredByHeader: false,
  distDir: process.env.NEXT_DIST_DIR || '.next',
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  images: { unoptimized: true },
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  // The benches are for building and testing. Out there they are empty, so there is nothing at their addresses.
  rewrites: () =>
    Promise.resolve({ beforeFiles: BENCH ? [] : [{ source: '/bench/:path*', destination: '/404' }] }),
  // The world lives in the visitor's browser; nothing here should be embedded elsewhere.
  headers: () =>
    Promise.resolve([
      {
        // Copies of real pages bring a stricter one (src/mirror/server/page.ts), so not for /api.
        source: '/((?!_next/|api/).*)',
        headers: [{ key: 'Content-Security-Policy', value: policy }]
      },
      {
        source: '/((?!_next/).*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
          {
            key: 'Permissions-Policy',
            value: `${['camera', 'microphone', 'geolocation'].map((name) => `${name}=(self)`).join(', ')}, ${UNUSED.map((name) => `${name}=()`).join(', ')}`
          },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' }
        ]
      }
    ])
};

module.exports = nextConfig;
