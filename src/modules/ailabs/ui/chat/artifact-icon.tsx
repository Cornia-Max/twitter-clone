import { CodeXml, FileText, Globe, Shapes } from 'lucide-react';
import { extensionOf } from '../../engine/chat/parse';
import type { Artifact, ArtifactKind } from '../../engine/chat/parse';

const ICONS = { html: Globe, svg: Shapes, code: CodeXml, markdown: FileText };
const NAMES: Record<ArtifactKind, string> = {
  html: 'Web page',
  svg: 'Image',
  code: 'Code',
  markdown: 'Document'
};

export function ArtifactIcon({ kind, size = 40 }: { kind: ArtifactKind; size?: number }): React.JSX.Element {
  const Icon = ICONS[kind];
  return (
    <span
      className='grid shrink-0 place-items-center rounded-[10px] bg-(--accent)/16 text-(--ink)'
      style={{ width: size, height: size }}
    >
      <Icon size={size / 2} strokeWidth={1.6} />
    </span>
  );
}
export const subtitleOf = (artifact: Artifact, version = 0): string =>
  [NAMES[artifact.kind], extensionOf(artifact).toUpperCase(), version > 0 && `Version ${version}`]
    .filter(Boolean)
    .join(' · ');
