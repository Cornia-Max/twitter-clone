import { useState } from 'react';
import { importPublic, importTemplate } from '../engine/sources';
import { templateById } from '../templates';
import { Button, Field, Input, TextLink } from '../kit/controls';
import { FrameworkIcon } from '../kit/marks';
import { Card, Note, Pill } from '../kit/surface';
import { useNav } from '../nav';
import { sourceQuery } from './configure';
import { NewFrame } from './index';

/** Makes a copy of a template, ours or a public one a "Deploy" button points at. */
export function CloneTemplate({ query }: { query: URLSearchParams }): React.JSX.Element {
  const { go } = useNav();
  const template = templateById(query.get('template'));
  const url = query.get('repository-url');
  const [name, setName] = useState(
    query.get('project-name') ??
      query.get('repository-name') ??
      template?.id ??
      url?.split('/').pop() ??
      'my-project'
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const source = template ? await importTemplate(template, name) : await importPublic(url ?? '');
      const ask = template?.env.map(({ key }) => key).join(',') ?? query.get('env');
      go(`/new?${sourceQuery({ ...source, name })}${ask ? `&ask=${encodeURIComponent(ask)}` : ''}`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The template could not be copied.');
      setBusy(false);
    }
  };

  if (!template && !url)
    return (
      <NewFrame onBack={() => go('/new')}>
        <Note kind='error'>This template does not exist.</Note>
        <TextLink className='mt-4' onClick={() => go('/new')}>
          Choose another one
        </TextLink>
      </NewFrame>
    );

  return (
    <NewFrame onBack={() => go('/new')}>
      <div className='grid items-start gap-8 @3xl:grid-cols-[1fr_1.2fr]'>
        <div>
          <h1 className='text-[32px] leading-10 font-semibold tracking-[-0.04em]'>
            {template?.name ?? url?.split('/').slice(-2).join('/')}
          </h1>
          <p className='mt-3 text-base leading-7 text-(--soft)'>
            {template?.description ?? 'A copy of this public repository becomes your project.'}
          </p>
          {template && (
            <div className='mt-5 flex flex-wrap gap-2'>
              <Pill icon={<FrameworkIcon name={template.framework} size={14} />}>{template.framework}</Pill>
              <Pill>{template.useCase}</Pill>
              <Pill>{Object.keys(template.files).length} files</Pill>
            </div>
          )}
          {template && (
            <ul className='mt-6 space-y-1 font-[family-name:var(--mono)] text-[13px] text-(--muted)'>
              {Object.keys(template.files)
                .sort()
                .map((path) => (
                  <li key={path}>{path.slice(1)}</li>
                ))}
            </ul>
          )}
        </div>
        <Card className='p-5 @3xl:p-6'>
          <form
            className='grid gap-5'
            onSubmit={(event) => {
              event.preventDefault();
              void create();
            }}
          >
            <Field
              label='Project Name'
              hint='Your code stays in this project. You can move it to GitHub later.'
            >
              {({ invalid: _, ...props }) => (
                <Input
                  {...props}
                  size='large'
                  value={name}
                  maxLength={48}
                  onChange={(event) =>
                    setName(event.target.value.toLowerCase().replace(/[^a-z0-9._-]+/g, '-'))
                  }
                />
              )}
            </Field>
            {error && <Note kind='error'>{error}</Note>}
            <Button type='submit' size='large' busy={busy} disabled={!name.trim()}>
              Create
            </Button>
          </form>
        </Card>
      </div>
    </NewFrame>
  );
}
