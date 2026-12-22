import type { Icon } from './icons';

/*
 * The menus behind the buttons of the header. The words come with every page, in the language it is in, and so do the
 * lists of benchmarks and models; where the other entries lead is only known to the scripts of the site, and here.
 */

/** Where the words of an entry stand among the texts of the page (a plain name stands for itself), and where it leads. */
type Row = [words: string, href: string, icon?: Icon, look?: 'dark'];
/** What the page itself brings for a menu; see header.ts. */
type List =
  | 'models'
  | 'providers'
  | 'evaluations'
  | 'olderEvaluations'
  | 'indexes'
  | 'capabilities'
  | 'cyberAndSafety'
  | 'cyberEvaluations'
  | 'safetyEvaluations'
  | 'decisionIndex'
  | 'decisionEvaluations'
  | 'agents';

export interface GroupPlan {
  title?: string;
  rows?: Row[];
  list?: List;
}
/** `section` is the heading the search shows the entries under, `tag` the small word beside them there. */
export interface TopicPlan {
  words: string;
  href?: string;
  section: string;
  tag?: string;
  groups: GroupPlan[];
}
export type MenuPlan = { words: string } & (
  { topics: TopicPlan[] } | { section: string; tag?: string; icon: Icon; rows: Row[] }
);

const keyLinks = (words: string, rows: Row[]): GroupPlan => ({
  title: 'sections.keyLinks',
  rows: rows.map(([name, ...rest]) => [/[ .]/.test(name) ? name : `${words}.${name}`, ...rest])
});

export const MENUS: MenuPlan[] = [
  {
    words: 'languageModels.label',
    topics: [
      {
        words: 'languageModels.models.label',
        href: '/models',
        section: 'models',
        tag: 'Language Models',
        groups: [
          {
            rows: [
              ['languageModels.models.allModels', '/models', undefined, 'dark'],
              ['languageModels.models.modelRecommender', '/models/recommend', 'sparkles', 'dark']
            ],
            list: 'models'
          }
        ]
      },
      {
        words: 'languageModels.releasesWithHosts.label',
        section: 'models',
        tag: 'Model Providers',
        groups: [{ list: 'providers' }]
      },
      {
        words: 'languageModels.openSourceModels.label',
        href: '/models/open-source',
        section: 'models',
        tag: 'Open Source',
        groups: [
          {
            title: 'languageModels.openSourceModels.description',
            rows: [
              ['languageModels.openSourceModels.allModels', '/models/open-source', 'infinity', 'dark'],
              ['axisLabels.largeModels', '/models/open-source/large'],
              ['axisLabels.mediumModels', '/models/open-source/medium'],
              ['axisLabels.smallModels', '/models/open-source/small'],
              ['axisLabels.tinyModels', '/models/open-source/tiny']
            ]
          }
        ]
      },
      {
        words: 'languageModels.evaluations.label',
        href: '/evaluations',
        section: 'evaluations',
        groups: [
          {
            title: 'languageModels.evaluations.description',
            rows: [['languageModels.evaluations.allEvaluations', '/evaluations', 'infinity', 'dark']],
            list: 'evaluations'
          },
          { title: 'sections.olderEvaluations', list: 'olderEvaluations' }
        ]
      },
      {
        words: 'languageModels.indexes.label',
        href: '/indexes',
        section: 'capabilities',
        groups: [{ list: 'indexes' }, { list: 'capabilities' }]
      },
      {
        words: 'languageModels.cyber.label',
        href: '/evaluations/artificial-analysis-cyber-index',
        section: 'evaluations',
        groups: [
          { list: 'cyberAndSafety' },
          { title: 'sections.cyberEvaluations', list: 'cyberEvaluations' },
          { title: 'sections.safetyEvaluations', list: 'safetyEvaluations' }
        ]
      },
      {
        words: 'languageModels.decisionModels.label',
        href: '/decision-evaluations',
        section: 'evaluations',
        tag: 'Decision Index',
        groups: [
          { list: 'decisionIndex' },
          {
            rows: [
              ['languageModels.decisionModels.allEvaluations', '/decision-evaluations', 'infinity', 'dark']
            ],
            list: 'decisionEvaluations'
          }
        ]
      },
      {
        words: 'AA-3D v2',
        href: '/evaluations/aa-3d',
        section: 'evaluations',
        tag: 'AA-3D v2',
        groups: [
          {
            title: 'languageModels.aa3d.description',
            rows: [
              ['languageModels.aa3d.leaderboard', '/evaluations/aa-3d', 'trophy'],
              ['languageModels.aa3d.explorer', '/3d/explorer', 'rotate-3d'],
              ['languageModels.aa3d.methodology', '/methodology/aa-3d', 'info']
            ]
          }
        ]
      },
      {
        words: 'languageModels.tools.label',
        section: 'tools',
        groups: [
          {
            title: 'languageModels.tools.description',
            rows: [
              ['languageModels.tools.modelComparison', '/models/comparisons', 'columns-3'],
              ['languageModels.tools.caching', '/models/caching', 'memory-stick'],
              ['languageModels.tools.microevals', '/microevals', 'sparkles']
            ]
          }
        ]
      }
    ]
  },
  {
    words: 'agents.label',
    topics: [
      {
        words: 'agents.coding',
        href: '/agents/coding-agents',
        section: 'agents',
        tag: 'Coding Agents',
        groups: [
          keyLinks('agents', [
            ['codingIndex', '/agents/coding-agents', 'chart-column-increasing'],
            ['codingComparisons', '/agents/coding-agents/comparisons', 'columns-3']
          ]),
          { title: 'sections.agents', list: 'agents' }
        ]
      },
      {
        words: 'agents.searchApi',
        href: '/agents/search-api',
        section: 'agents',
        tag: 'Search API',
        groups: [keyLinks('agents', [['searchApiIndex', '/agents/search-api', 'chart-column-increasing']])]
      },
      {
        words: 'agents.chatbots',
        href: '/agents/chatbots',
        section: 'agents',
        tag: 'Chatbots',
        groups: [keyLinks('agents', [['chatbotsComparison', '/agents/chatbots', 'chart-column-increasing']])]
      }
    ]
  },
  {
    words: 'speechImageAndVideo.label',
    topics: [
      {
        words: 'speechImageAndVideo.imageGeneration.label',
        href: '/image/leaderboard/text-to-image',
        section: 'imageGeneration',
        tag: 'Image',
        groups: [
          keyLinks('speechImageAndVideo.imageGeneration', [
            ['Image Arena', '/image/arena', 'swords'],
            ['textToImageLeaderboard', '/image/leaderboard/text-to-image', 'trophy'],
            ['imageEditingLeaderboard', '/image/leaderboard/editing', 'trophy'],
            ['compareModels', '/image/models', 'waypoints'],
            ['compareProviders', '/image/providers', 'server'],
            ['methodology', '/methodology/image', 'info']
          ])
        ]
      },
      {
        words: 'speechImageAndVideo.speechToSpeech.label',
        href: '/speech-to-speech',
        section: 'speech',
        tag: 'Speech to Speech',
        groups: [
          keyLinks('speechImageAndVideo.speechToSpeech', [
            ['compareModelsAndProviders', '/speech-to-speech', 'waypoints'],
            ['Speech Agent Leaderboard', '/speech-to-speech/arena', 'trophy'],
            ['arenaOverviewAndExamples', '/speech-to-speech/arena/overview', 'info'],
            ['methodology', '/methodology/speech-to-speech-benchmarking', 'info']
          ])
        ]
      },
      {
        words: 'speechImageAndVideo.speechToText.label',
        href: '/speech-to-text/non-streaming',
        section: 'speech',
        tag: 'Speech to Text',
        groups: [
          keyLinks('speechImageAndVideo.speechToText', [
            ['nonStreaming', '/speech-to-text/non-streaming', 'globe'],
            ['streaming', '/speech-to-text/streaming', 'audio-lines'],
            ['methodology', '/methodology/speech-to-text', 'info']
          ])
        ]
      },
      {
        words: 'speechImageAndVideo.textToSpeech.label',
        href: '/text-to-speech/models',
        section: 'speech',
        tag: 'Text to Speech',
        groups: [
          keyLinks('speechImageAndVideo.textToSpeech', [
            ['Speech Arena', '/text-to-speech/arena', 'swords'],
            ['exploreVoices', '/text-to-speech/speech-explorer', 'compass'],
            ['providerVoiceLeaderboard', '/text-to-speech/leaderboard/provider-voice', 'trophy'],
            ['controlledVoiceLeaderboard', '/text-to-speech/leaderboard/controlled-voice', 'trophy'],
            ['compareModels', '/text-to-speech/models', 'waypoints'],
            ['compareProviders', '/text-to-speech/providers', 'server'],
            ['methodology', '/methodology/text-to-speech', 'info']
          ])
        ]
      },
      {
        words: 'speechImageAndVideo.videoGeneration.label',
        href: '/video/leaderboard/text-to-video',
        section: 'video',
        tag: 'Video',
        groups: [
          keyLinks('speechImageAndVideo.videoGeneration', [
            ['videoArena', '/video/arena', 'swords'],
            ['textToVideoLeaderboard', '/video/leaderboard/text-to-video', 'trophy'],
            ['imageToVideoLeaderboard', '/video/leaderboard/image-to-video', 'trophy'],
            ['videoEditingLeaderboard', '/video/leaderboard/video-editing', 'trophy'],
            ['compareModels', '/video/models', 'waypoints'],
            ['compareProviders', '/video/providers', 'server'],
            ['methodology', '/methodology/video', 'info']
          ])
        ]
      },
      {
        words: 'speechImageAndVideo.musicGeneration.label',
        href: '/music/leaderboard/vocals',
        section: 'music',
        tag: 'Music',
        groups: [
          keyLinks('speechImageAndVideo.musicGeneration', [
            ['Music Arena', '/music/arena', 'swords'],
            ['vocalsLeaderboard', '/music/leaderboard/vocals', 'trophy'],
            ['instrumentalLeaderboard', '/music/leaderboard/instrumental', 'trophy'],
            ['methodology', '/methodology/music', 'info']
          ])
        ]
      }
    ]
  },
  {
    words: 'inference.label',
    topics: [
      {
        words: 'inference.hardwareInferenceStacks',
        href: '/hardware-inference-stack',
        section: 'inference',
        groups: [
          {
            title: 'inference.chooseComputeScale',
            rows: [
              ['inference.datacenter', '/hardware-inference-stack/datacenter', 'server'],
              ['inference.workstation', '/hardware-inference-stack/laptops-workstations', 'pc-case'],
              ['inference.portableDevices', '/hardware-inference-stack/mobile-phones', 'smartphone']
            ]
          }
        ]
      },
      {
        words: 'inference.serverlessApis',
        section: 'models',
        tag: 'Model Providers',
        groups: [{ list: 'providers' }]
      }
    ]
  },
  {
    words: 'leaderboards.label',
    section: 'leaderboards',
    tag: 'Leaderboard',
    icon: 'chart-no-axes-column-increasing',
    rows: [
      ['leaderboards.models', '/leaderboards/models'],
      ['leaderboards.modelApiEndpoints', '/leaderboards/providers'],
      ['leaderboards.textToImage', '/image/leaderboard/text-to-image'],
      ['leaderboards.imageEditing', '/image/leaderboard/editing'],
      ['leaderboards.textToVideo', '/video/leaderboard/text-to-video'],
      ['leaderboards.imageToVideo', '/video/leaderboard/image-to-video'],
      ['leaderboards.videoEditing', '/video/leaderboard/video-editing'],
      ['leaderboards.speechToText', '/speech-to-text/non-streaming'],
      ['leaderboards.textToSpeech', '/text-to-speech/leaderboard/provider-voice'],
      ['leaderboards.music', '/music/leaderboard/vocals'],
      ['AA-3D v2', '/evaluations/aa-3d']
    ]
  },
  {
    words: 'about.label',
    section: 'about',
    icon: 'info',
    rows: [
      ['about.aboutUs', '/about'],
      ['about.methodology', '/methodology'],
      ['about.articles', '/articles'],
      ['about.changelog', '/changelog'],
      ['about.forGovernment', '/government'],
      ['about.researchGrants', '/research-grants'],
      ['about.dataApi', '/data-api'],
      ['about.brandKit', '/brand-kit'],
      ['about.careers', '/careers'],
      ['about.contact', '/contact'],
      ['about.features', '/features'],
      ['about.pricing', '/pricing']
    ]
  }
];

/** What the search suggests before anything is typed. */
export const SUGGESTED = [
  '/leaderboards/models',
  '/leaderboards/providers',
  '/evaluations/artificial-analysis-intelligence-index',
  '/evaluations',
  '/models/recommend',
  '/microevals',
  '/image/arena',
  '/video/arena',
  '/text-to-speech/arena',
  '/music/arena'
];
