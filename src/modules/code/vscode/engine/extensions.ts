import { code } from './state';

export interface Extension {
  id: string;
  name: string;
  publisher: string;
  about: string;
  /** Markdown for its page: what it does in this editor, nothing else. */
  details: string;
  mark:
    | { path: 'python' | 'copilot' | 'vercel' | 'git' }
    | { icon: 'play' | 'open-preview' | 'remote' | 'github' };
  colour: string;
}

/** Parts of this editor that can be switched off. There is no marketplace behind it, and the view says so. */
export const EXTENSIONS: Extension[] = [
  {
    id: 'copilot',
    name: 'GitHub Copilot',
    publisher: 'GitHub',
    about: 'Your AI pair programmer. Answered by Claude with your own key.',
    details:
      'Chat about the open folder, let it propose changes to files, and get grey suggestions while you type.\n\n- **Chat** (`Ctrl+Alt+I`) reads the files you attach and answers with changes you can apply or drop. Applied changes stay unsaved until you save them.\n- **Suggestions** appear after a short pause. `Tab` accepts, `Escape` dismisses.\n- Claude answers, through the key in Settings. Requests cost you real money there, so nothing is sent before you switch Copilot on.',
    mark: { path: 'copilot' },
    colour: '#6e40c9'
  },
  {
    id: 'python',
    name: 'Python',
    publisher: 'Microsoft',
    about: 'Syntax checks for Python, JavaScript, TypeScript, CSS and YAML.',
    details:
      'Reports what the grammar of a language does not allow: a bracket that is never closed, an unexpected word, a missing colon. Everything it finds is listed under Problems (`Ctrl+Shift+M`).\n\nIt does not check types or imports. JSON is always checked, by the editor itself.',
    mark: { path: 'python' },
    colour: '#3776ab'
  },
  {
    id: 'code-runner',
    name: 'Code Runner',
    publisher: 'Jun Han',
    about: 'Run Python, JavaScript and shell files in the terminal.',
    details:
      'Adds the triangle at the top right of the editor and `Ctrl+F5`. The file is saved and started in the integrated terminal, on the machine the folder is on. The command is written out, so you can repeat it by hand.\n\nThere is no debugger behind it: no breakpoints and no stepping.',
    mark: { icon: 'play' },
    colour: '#d13438'
  },
  {
    id: 'live-preview',
    name: 'Live Preview',
    publisher: 'Microsoft',
    about: 'Shows an HTML or SVG file next to its code, as you type.',
    details:
      'Open a page and press the preview button at the top right, or `Ctrl+K V`. Style sheets, scripts and pictures are taken from the folder, unsaved changes included.\n\nScripts run in a closed frame without network access.',
    mark: { icon: 'open-preview' },
    colour: '#0078d4'
  },
  {
    id: 'vercel',
    name: 'Vercel',
    publisher: 'Vercel',
    about: 'Deploy the open folder with the Vercel CLI.',
    details:
      'Adds **Deploy** to Run and Debug and to the command palette. It types `vercel` into the terminal: sign in there the first time, answer its questions, and get the address of the deployment.',
    mark: { path: 'vercel' },
    colour: '#000000'
  }
];

export const enabled = (id: string, disabled = code.get().disabled): boolean => !disabled.includes(id);
export const setEnabled = (id: string, on: boolean): void =>
  code.set(
    (s) => void (s.disabled = on ? s.disabled.filter((one) => one !== id) : [...new Set([...s.disabled, id])])
  );
