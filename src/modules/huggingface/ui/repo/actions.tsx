import { useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { CodeBlock, copyText } from '@/ui/code-block';
import { useMe } from '../../engine/me';
import { report } from '../../engine/review';
import { isPinned, togglePin } from '../org';
import { snippetsOf } from './snippets';
import { btn, btnDark, Drop, Icon, input, link, Modal, Notice, useFollow, useNav } from '../kit';
import prose from '../prose.module.css';
import type { RepoView } from './view';
import type { Snippet } from './snippets';

export const filesOf = (repo: RepoView): string[] =>
  repo.record
    ? repo.record.files.map(({ path }) => path)
    : (repo.info?.siblings ?? []).map(({ rfilename }) => rfilename);

export function UseMenu({ repo }: { repo: RepoView }): React.JSX.Element {
  const [open, setOpen] = useState<Snippet | null>(null);
  const { navigate } = useNav();
  const follow = useFollow();
  const snippets = snippetsOf(repo, filesOf(repo));
  const head = 'px-3 py-1.5 text-sm text-gray-500';
  const row =
    'flex w-full cursor-pointer items-center px-3 py-1.5 text-left leading-tight hover:bg-gray-50 dark:hover:bg-gray-800';
  const quantised =
    repo.type === 'model' && !snippets.some(({ id }) => id === 'llama.cpp') && repo.provenance === 'mirrored';
  return (
    <>
      <Drop
        label={`Use this ${repo.type}`}
        align='end'
        className='w-56 py-0'
        trigger={
          <button type='button' className={cn(btnDark, 'text-sm')}>
            <Icon name='use' className='mr-1' />
            {`Use this ${repo.type}`}
            <Icon name='caret' className='ml-1 text-xs text-gray-400' />
          </button>
        }
      >
        {(close) => (
          <>
            {(['Libraries', 'Notebooks', 'Local Apps', 'Download'] as const).map((group) => {
              const list = snippets.filter((snippet) => snippet.group === group);
              if (!list.length) return null;
              return (
                <div key={group}>
                  <p className={head}>{group}</p>
                  {list.map((snippet) => (
                    <button
                      key={snippet.id}
                      type='button'
                      className={row}
                      onClick={() => {
                        close();
                        if (snippet.to) follow(snippet.to);
                        else setOpen(snippet);
                      }}
                    >
                      <Icon name={snippet.icon} className='mr-1.5' />
                      {snippet.label}
                    </button>
                  ))}
                </div>
              );
            })}
            {quantised && (
              <p className='mx-3 mt-1 border-t border-gray-200 py-2 text-xs text-gray-600 dark:border-gray-700 dark:text-gray-400'>
                <button
                  type='button'
                  className={cn(link, 'cursor-pointer')}
                  onClick={() => {
                    close();
                    navigate(`/models?other=base_model:quantized:${repo.id}`);
                  }}
                >
                  Browse Quantizations
                </button>{' '}
                to use this model in llama.cpp, Ollama, LM Studio, or any compatible app.
              </p>
            )}
          </>
        )}
      </Drop>
      <Modal
        open={!!open}
        onClose={() => setOpen(null)}
        title={`How to use ${repo.id} with ${open?.label ?? ''}`}
        wide
      >
        {repo.access !== 'granted' && (
          <Notice tone='yellow' className='mb-4'>
            This is a gated repository. Request access on its page first, then log in with a token:{' '}
            <code>hf auth login</code>
          </Notice>
        )}
        <div className='space-y-4'>
          {open?.blocks.map((block) => (
            <div key={block.code}>
              {block.title && <h3 className='mb-1.5 font-semibold'>{block.title}</h3>}
              <CodeBlock
                code={block.code}
                language={block.language}
                copy
                className={cn(prose.code, 'bg-gray-50! dark:bg-gray-950!', 'rounded-lg text-sm')}
              />
            </div>
          ))}
        </div>
      </Modal>
    </>
  );
}

const ENDPOINTS = 'https://endpoints.huggingface.co';
const PARTNERS: [label: string, to: string][][] = [
  [
    ['HF Inference Endpoints', ENDPOINTS],
    ['HF Jobs', '/docs/huggingface_hub/guides/jobs']
  ],
  [
    ['Amazon SageMaker AI', '/docs/sagemaker/index'],
    ['Microsoft Foundry', '/docs/microsoft-azure/index'],
    ['Google Cloud', '/docs/google-cloud/index']
  ]
];

export function DeployMenu({ repo }: { repo: RepoView }): React.JSX.Element {
  const follow = useFollow();
  const { navigate } = useNav();
  const runs = repo.task === 'text-generation' && repo.library !== 'peft';
  return (
    <Drop
      label='Deploy'
      items={[
        runs && {
          label: 'Spaces',
          onSelect: () =>
            navigate(
              `/new-space?sdk=gradio&template=${repo.chatTemplate ? 'chatbot' : 'text'}&model=${encodeURIComponent(repo.id)}`
            )
        },
        runs && ('divider' as const),
        ...PARTNERS.flatMap((list, i) => [
          i > 0 && ('divider' as const),
          ...list.map(([label, to]) => ({
            label,
            onSelect: () =>
              follow(
                to === ENDPOINTS && repo.type === 'model'
                  ? `${to}/new?repository=${encodeURIComponent(repo.id)}`
                  : to
              )
          }))
        ])
      ]}
      trigger={
        <button type='button' className={cn(btn, 'text-sm')}>
          <Icon name='deploy' className='mr-1' />
          Deploy
          <Icon name='caret' className='ml-1 text-xs text-gray-500' />
        </button>
      }
    />
  );
}

export function MoreMenu({ repo }: { repo: RepoView }): React.JSX.Element {
  const me = useMe();
  const { navigate } = useNav();
  const [reporting, setReporting] = useState(false);
  return (
    <>
      <Drop
        label='More actions'
        align='end'
        items={[
          {
            label: 'Clone repository',
            onSelect: () =>
              void copyText(`git clone https://huggingface.co${repo.path}`).then(
                (done) => done && toast('git clone command copied')
              )
          },
          {
            label: 'Copy link',
            onSelect: () =>
              void copyText(`https://huggingface.co${repo.path}`).then((done) => done && toast('Link copied'))
          },
          repo.mine &&
            repo.org && {
              label: isPinned(repo.owner, repo.key) ? 'Unpin from the page' : 'Pin to the page',
              onSelect: () => togglePin(repo.owner, repo.key)
            },
          { label: 'Commit history', onSelect: () => navigate(`${repo.path}/commits/main`) },
          !repo.mine &&
            !!repo.record && {
              label: 'Report this repository',
              danger: true,
              onSelect: () => (me ? setReporting(true) : navigate(`/login?next=${repo.path}`))
            }
        ]}
        trigger={
          <button type='button' aria-label='More actions' className={cn(btn, 'px-1.5! py-1.5!')}>
            <Icon name='dots' />
          </button>
        }
      />
      <Report open={reporting} onClose={() => setReporting(false)} repo={repo} />
    </>
  );
}

function Report({
  open,
  onClose,
  repo
}: {
  open: boolean;
  onClose: () => void;
  repo: RepoView;
}): React.JSX.Element {
  const me = useMe();
  const [text, setText] = useState('');
  return (
    <Modal open={open} onClose={onClose} title='Report this repository'>
      <p className='mb-3 text-gray-500'>
        Tell the Hugging Face content team what is wrong: rights, malware, impersonation, harmful content.
        They look at what is in the repository and decide themselves.
      </p>
      <textarea
        aria-label='What is wrong'
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={5}
        className={cn(input, 'h-auto py-2')}
      />
      <div className='mt-4 flex justify-end'>
        <button
          type='button'
          disabled={text.trim().length < 12 || !me}
          className={btnDark}
          onClick={() => {
            report(repo.key, text.trim(), me?.username ?? 'a user');
            toast('Report sent. The team answers by email if it needs to.');
            setText('');
            onClose();
          }}
        >
          Send report
        </button>
      </div>
    </Modal>
  );
}
