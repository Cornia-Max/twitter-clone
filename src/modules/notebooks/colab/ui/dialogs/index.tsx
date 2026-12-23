import { useView } from '../context';
import { GitHubDialog } from './github';
import { OpenDialog } from './open';
import { PaletteDialog } from './palette';
import { RevisionsDialog } from './revisions';
import { RuntimeTypeDialog } from './runtime-type';
import { SettingsDialog } from './settings';
import {
  ConfirmDialog,
  CustomVmDialog,
  InfoDialog,
  NotebookSettingsDialog,
  ProblemDialog,
  QuestionDialog,
  SessionsDialog,
  ShareDialog,
  ShortcutsDialog,
  SignInDialog
} from './simple';

export function Dialogs(): React.JSX.Element {
  const dialog = useView((s) => s.dialog);
  return (
    <>
      {dialog === 'runtime-type' && <RuntimeTypeDialog />}
      {dialog === 'open' && <OpenDialog />}
      {dialog === 'settings' && <SettingsDialog />}
      {dialog === 'shortcuts' && <ShortcutsDialog />}
      {dialog === 'info' && <InfoDialog />}
      {dialog === 'palette' && <PaletteDialog />}
      {dialog === 'share' && <ShareDialog />}
      {dialog === 'github' && <GitHubDialog />}
      {dialog === 'revisions' && <RevisionsDialog />}
      {dialog === 'sessions' && <SessionsDialog />}
      {dialog === 'custom-vm' && <CustomVmDialog />}
      {dialog === 'notebook-settings' && <NotebookSettingsDialog />}
      {dialog === 'sign-in' && <SignInDialog />}
      {(dialog === 'delete-runtime' || dialog === 'factory-reset' || dialog === 'restart') && (
        <ConfirmDialog kind={dialog} />
      )}
      <ProblemDialog />
      <QuestionDialog />
    </>
  );
}
