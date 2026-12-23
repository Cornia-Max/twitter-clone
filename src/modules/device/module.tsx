import { lazy } from 'react';
import { HOUR } from '@/kernel/clock';
import { provideDrive } from './drive/drive';
import { startSharing } from './drive/shared';
import { emptyExpired } from './files/trash';
import { startHouse as startStorePages } from './play/house';
import { startPlay } from './play/store';
import { startHouse } from './youtube/house';
import { startTalk } from './youtube/talk';
import type { ModuleDef } from '@/contracts/module';

const Camera = lazy(() => import('./camera/ui/camera'));
const Drive = lazy(() => import('./drive/ui/drive'));
const Files = lazy(() => import('./files/ui/files'));
const Play = lazy(() => import('./play/ui/play'));
const Maps = lazy(() => import('./maps/ui/maps'));
const Photos = lazy(() => import('./photos/ui/photos'));
const Weather = lazy(() => import('./weather/ui/weather'));
const YouTube = lazy(() => import('./youtube/ui/youtube'));

const definition: ModuleDef = {
  id: 'device',
  apps: [
    { id: 'play', name: 'Play Store', brand: 'play', component: Play, preinstalled: true, dock: true },
    {
      id: 'camera',
      name: 'Camera',
      brand: 'camera',
      component: Camera,
      preinstalled: true,
      dock: true,
      chrome: { background: '#000000', foreground: 'light' },
      store: {
        developer: 'Google LLC',
        category: 'Photography',
        sizeMb: 128,
        summary: 'Take beautiful photos and videos',
        description:
          'Photos, videos and long exposures with the camera of the device you are holding: switch between front and back, zoom, set a timer, and brighten the night with Night Sight. Every picture goes to your gallery and can be shared from there.',
        contentRating: 'Everyone'
      }
    },
    {
      id: 'photos',
      name: 'Photos',
      brand: 'photos',
      component: Photos,
      preinstalled: true,
      store: {
        developer: 'Google LLC',
        category: 'Photography',
        rating: 4.4,
        reviews: '54.3M',
        downloads: '10B+',
        sizeMb: 160,
        summary: 'The home for your memories. Relive, share, and organize your photos.',
        description:
          'Your photos and videos in one place, sorted by day. Find pictures by date, name or place, put them into albums, crop and adjust them, and make collages. Deleted pictures wait in the trash before they are gone.',
        contentRating: 'Everyone'
      }
    },
    {
      id: 'files',
      name: 'Files',
      brand: 'files',
      component: Files,
      preinstalled: true,
      store: {
        developer: 'Google LLC',
        category: 'Tools',
        rating: 4.5,
        reviews: '9.16M',
        downloads: '5B+',
        sizeMb: 20,
        summary: 'Clean up your phone, find files, play media, and share files offline',
        description:
          'Browse everything on your phone and the machines connected to it. Free up space with suggestions for large, old and duplicate files, open zip archives, and copy files to Google Drive.',
        contentRating: 'Everyone'
      }
    },
    {
      id: 'weather',
      name: 'Weather',
      brand: 'weather',
      component: Weather,
      preinstalled: true,
      store: {
        developer: 'Google LLC',
        category: 'Weather',
        sizeMb: 24,
        summary: 'Forecasts for the places that matter to you',
        description:
          'The weather where you are and in the cities you save: hour by hour, for the next ten days, with wind, rain, sun and official warnings.',
        contentRating: 'Everyone'
      }
    },
    {
      id: 'maps',
      name: 'Maps',
      brand: 'maps',
      component: Maps,
      preinstalled: true,
      store: {
        developer: 'Google LLC',
        category: 'Travel & Local',
        rating: 3.5,
        reviews: '19.6M',
        downloads: '10B+',
        sizeMb: 185,
        summary: 'Real-time GPS navigation & local suggestions for food, events, & activities',
        description:
          'Search for places anywhere, save the ones you like, and get directions by car, by bike or on foot, step by step.',
        contentRating: 'Everyone'
      }
    },
    {
      id: 'youtube',
      name: 'YouTube',
      brand: 'youtube',
      component: YouTube,
      preinstalled: true,
      store: {
        developer: 'Google LLC',
        category: 'Video Players & Editors',
        rating: 3.8,
        reviews: '173M',
        downloads: '10B+',
        sizeMb: 165,
        summary: 'Enjoy your favorite videos and channels with the official YouTube app.',
        description:
          'Search for videos, watch them and pick up where you stopped. Subscribe to channels, like videos and keep some of them for later.',
        contentRating: 'Teen'
      }
    },
    {
      id: 'drive',
      name: 'Drive',
      brand: 'drive',
      component: Drive,
      preinstalled: true,
      store: {
        developer: 'Google LLC',
        category: 'Productivity',
        rating: 4.3,
        reviews: '10.9M',
        downloads: '10B+',
        sizeMb: 95,
        summary: 'Store, access, and share securely with Google Drive, part of Google Workspace.',
        description:
          'A safe place for your files, with 15 GB for every Google Account. Upload from your phone or computer, keep files in folders, search them, share them with a link, and open notebooks in Colab.',
        contentRating: 'Everyone'
      }
    }
  ],
  sites: [
    {
      hosts: ['drive.google.com'],
      title: 'Home - Google Drive',
      brand: 'drive',
      component: Drive,
      appId: 'drive'
    },
    {
      hosts: ['youtube.com', 'm.youtube.com', 'youtu.be'],
      title: 'YouTube',
      brand: 'youtube',
      component: YouTube,
      appId: 'youtube'
    },
    { hosts: ['maps.google.com'], title: 'Google Maps', brand: 'maps', component: Maps, appId: 'maps' },
    {
      hosts: ['play.google.com'],
      title: 'Android Apps on Google Play',
      brand: 'play',
      component: Play,
      appId: 'play'
    },
    {
      hosts: ['photos.google.com'],
      title: 'Photos - Google Photos',
      brand: 'photos',
      component: Photos,
      appId: 'photos'
    }
  ],
  start: () => {
    provideDrive();
    return [...startPlay(), ...startStorePages(), ...startHouse(), ...startTalk(), ...startSharing()];
  },
  ticks: [{ everyMs: HOUR, run: (now) => void emptyExpired(now) }]
};
export default definition;
