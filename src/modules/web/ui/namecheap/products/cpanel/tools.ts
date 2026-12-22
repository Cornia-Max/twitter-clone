import { lazy } from 'react';
import {
  Archive,
  CircleAlert,
  ChartSpline,
  FileKey,
  FileText,
  Folder,
  Globe,
  HardDrive,
  History,
  Network,
  PieChart,
  ShieldCheck,
  User
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ComponentType, LazyExoticComponent } from 'react';
import type { PageProps } from './kit';

export interface Tool {
  /** First part of the address below /frontend/jupiter/. */
  at: string;
  name: string;
  icon: LucideIcon;
  badge?: LucideIcon;
  page: LazyExoticComponent<ComponentType<PageProps>>;
}
export interface Group {
  name: string;
  icon: LucideIcon;
  tools: Tool[];
}

const metrics = (name: 'Visitors' | 'Errors' | 'Awstats' | 'RawAccess'): Tool['page'] =>
  lazy(() => import('./metrics').then((m) => ({ default: m[name] })));

/** The tools page in its real order. Only what works on this server is listed. */
export const GROUPS: Group[] = [
  {
    name: 'Files',
    icon: Folder,
    tools: [
      {
        at: 'filemanager',
        name: 'File Manager',
        icon: User,
        badge: Folder,
        page: lazy(() => import('./files'))
      },
      {
        at: 'diskusage',
        name: 'Disk Usage',
        icon: HardDrive,
        badge: PieChart,
        page: lazy(() => import('./disk'))
      },
      { at: 'backup', name: 'Backup', icon: History, page: lazy(() => import('./backup')) }
    ]
  },
  {
    name: 'Domains',
    icon: Globe,
    tools: [
      { at: 'domains', name: 'Domains', icon: Globe, page: lazy(() => import('./domains')) },
      {
        at: 'zone_editor',
        name: 'Zone Editor',
        icon: Network,
        badge: FileText,
        page: lazy(() => import('./zone'))
      }
    ]
  },
  {
    name: 'Metrics',
    icon: ChartSpline,
    tools: [
      { at: 'visitors', name: 'Visitors', icon: User, badge: ChartSpline, page: metrics('Visitors') },
      { at: 'errors', name: 'Errors', icon: CircleAlert, page: metrics('Errors') },
      { at: 'awstats', name: 'Awstats', icon: ChartSpline, page: metrics('Awstats') },
      { at: 'raw', name: 'Raw Access', icon: FileText, badge: Archive, page: metrics('RawAccess') }
    ]
  },
  {
    name: 'Security',
    icon: ShieldCheck,
    tools: [
      {
        at: 'security/tls_status',
        name: 'SSL/TLS Status',
        icon: FileKey,
        badge: ShieldCheck,
        page: lazy(() => import('./ssl'))
      }
    ]
  }
];

export const TOOLS = GROUPS.flatMap(({ tools }) => tools);
export const toolAt = (path: string): Tool | undefined =>
  TOOLS.find(({ at }) => path === at || path.startsWith(`${at}/`));
