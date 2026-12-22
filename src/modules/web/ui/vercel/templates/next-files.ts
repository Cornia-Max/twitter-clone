import { json } from './types';

/** What every Next.js template begins with. */
export const nextProject = (name: string): Record<string, string> => ({
  '/package.json': json({
    name,
    version: '0.1.0',
    private: true,
    scripts: { dev: 'next dev', build: 'next build', start: 'next start' },
    dependencies: { next: '15.5.2', react: '19.1.0', 'react-dom': '19.1.0' }
  }),
  '/tsconfig.json': json({ compilerOptions: { jsx: 'preserve', strict: true, paths: { '@/*': ['./*'] } } })
});
