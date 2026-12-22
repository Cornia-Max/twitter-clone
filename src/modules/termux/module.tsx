import { lazy } from 'react';
import { watchConfig } from './engine/config';
import { watchNotification } from './engine/notification';
import { watchSessions } from './engine/sessions';
import { watchStorage } from './engine/storage';
import type { ModuleDef } from '@/contracts/module';

/** Termux: the phone's terminal, with several sessions on the phone itself or on rented machines. */
const definition: ModuleDef = {
  id: 'termux',
  apps: [
    {
      id: 'terminal',
      name: 'Termux',
      brand: 'termux',
      component: lazy(() => import('./ui/termux')),
      chrome: { background: '#000000', foreground: 'light' },
      preinstalled: true,
      dock: true,
      store: {
        developer: 'Fredrik Fornwall',
        category: 'Tools',
        rating: 4.4,
        reviews: '139K',
        downloads: '10M+',
        sizeMb: 104,
        summary: 'Terminal emulator with packages',
        description:
          'Termux combines powerful terminal emulation with an extensive Linux package collection.\n\n• Enjoy the bash and zsh shells.\n• Edit files with nano and vim.\n• Access servers over ssh.\n• Compile code with gcc and clang.\n• Use the python console as a pocket calculator.\n• Check out projects with git and subversion.\n• Run text-based games with frotz.\n\nAt first start a small base system is downloaded - desired packages can then be installed using the apt package manager known from the Debian and Ubuntu Linux distributions. Access the built-in help by long-pressing anywhere on the terminal and selecting the Help menu option to learn more.',
        contentRating: 'Everyone'
      }
    }
  ],
  start: () => [watchConfig(), watchSessions(), watchNotification(), watchStorage()]
};

export default definition;
