import { lazy, Suspense } from 'react';
import cn from 'clsx';
import { os } from '@/os/api';
import { codeColour, codePalette } from './code-theme';
import type { CSSProperties } from 'react';
import type { Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { CodeLanguage } from './code-language';
import type { CodeTheme } from './code-theme';

export { languageOf, toLanguage } from './code-language';
export type { CodeLanguage } from './code-language';

/** Lines and columns count from 1, as compilers and linters print them. */
export interface CodeDiagnostic {
  line: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
  message: string;
  severity: 'error' | 'warning' | 'info';
  source?: string;
}

export interface CodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  /** From `languageOf(path)`; fence names such as 'py' work too. */
  language?: CodeLanguage | (string & {});
  /** Follows the device theme by default. */
  theme?: CodeTheme;
  readOnly?: boolean;
  /** Ctrl/Cmd-S. */
  onSave?: (value: string) => void;
  /** Shift-Enter and Ctrl/Cmd-Enter, as in notebooks. */
  onRun?: (value: string, view: EditorView, how: 'shift' | 'mod') => void;
  diagnostics?: CodeDiagnostic[];
  /** Caret position for a status bar, from 1, plus how many characters are selected. */
  onCursor?: (position: { line: number; column: number; selected: number }) => void;
  onFocusChange?: (focused: boolean) => void;
  /** The CodeMirror view, for jumping to a line or running commands. */
  onReady?: (view: EditorView) => void;
  /**
   * Fills its parent by default. `auto` grows with the content (notebook cells), a number is a fixed height in px.
   */
  height?: 'fill' | 'auto' | number;
  maxHeight?: number;
  minHeight?: number;
  lineNumbers?: boolean;
  wrap?: boolean;
  fontSize?: number;
  tabSize?: number;
  placeholder?: string;
  autoFocus?: boolean;
  label?: string;
  /** Extra CodeMirror extensions. Keep the array stable (module constant or useMemo). */
  extensions?: Extension[];
  /** Colours can be changed with `--code-*` variables, e.g. '[--code-bg:#0d1117]'. */
  className?: string;
  style?: CSSProperties;
}

const Editor = lazy(() => import('./code-editor-view'));

/** A real code editor (CodeMirror 6) with VS Code's colours, search and keys. Loads itself on first use. */
export function CodeEditor(props: CodeEditorProps): React.JSX.Element {
  const device = os.use((s) => s.theme);
  const { value, height = 'fill', fontSize = 13, minHeight, maxHeight, className, style } = props;
  const theme = props.theme ?? device;
  return (
    <div
      className={cn(
        'relative font-mono',
        height !== 'auto' && 'overflow-hidden',
        height === 'fill' && 'h-full',
        className
      )}
      style={{
        ...codePalette(theme),
        colorScheme: theme,
        background: codeColour('bg'),
        color: codeColour('fg'),
        fontSize,
        fontVariantLigatures: 'none',
        height: typeof height === 'number' ? height : undefined,
        minHeight,
        maxHeight,
        ...style
      }}
    >
      <Suspense
        fallback={
          <pre className='h-full overflow-hidden px-12 py-1 leading-[1.5]'>{value.slice(0, 20_000)}</pre>
        }
      >
        <Editor {...props} theme={theme} />
      </Suspense>
    </div>
  );
}
