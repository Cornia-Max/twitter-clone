import { useMemo, useState } from 'react';
import { toast } from '@/os/api';
import { Markdown } from '@/ui/markdown';
import { copyToClipboard } from '@/ui/terminal';
import { saveReport, shareReport } from './report-actions';
import { aboutText } from '../engine/report';
import { prefs } from '../engine/state';
import { Activity, Category, Preference, SwitchPreference } from './activity';
import { AlertDialog } from './dialogs';
import type { LogLevel } from '../engine/state';
import type { SurfaceProps } from '@/contracts/module';

const LEVELS: LogLevel[] = ['Off', 'Normal', 'Debug', 'Verbose'];

function LogLevelDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const level = prefs.use((s) => s.logLevel);
  return (
    <AlertDialog
      title='Log Level'
      label='Log Level'
      onClose={onClose}
      flush
      negative={{ label: 'Cancel', onClick: onClose }}
    >
      <div role='radiogroup' aria-label='Log Level'>
        {LEVELS.map((option) => (
          <button
            key={option}
            type='button'
            role='radio'
            aria-checked={option === level}
            className='flex h-12 w-full items-center gap-8 px-6 text-left text-[16px] hover:bg-black/4 focus-visible:bg-black/8 dark:hover:bg-white/6'
            onClick={() => {
              prefs.set((s) => void (s.logLevel = option));
              onClose();
            }}
          >
            <span className='grid h-5 w-5 place-items-center rounded-full border-2 border-black/54 dark:border-white/70'>
              {option === level && (
                <span className='h-2.5 w-2.5 rounded-full bg-[#212121] dark:bg-[#bdbdbd]' />
              )}
            </span>
            {option}
          </button>
        ))}
      </div>
    </AlertDialog>
  );
}

function About({ back }: { back: () => void }): React.JSX.Element {
  const text = useMemo(() => aboutText(), []);
  return (
    <Activity
      title='About'
      back={back}
      actions={[
        { label: 'Share', onSelect: () => shareReport('About', text) },
        {
          label: 'Copy',
          onSelect: () => void copyToClipboard(text).then(() => toast('Copied to clipboard'))
        },
        { label: 'Save to file', onSelect: () => void saveReport('about', text) }
      ]}
    >
      <Markdown text={text} className='p-2 text-[14px]' />
    </Activity>
  );
}

/** Termux Settings and its pages, by route: /settings/termux/debugging and so on. */
export function Settings({
  path,
  navigate,
  back
}: Pick<SurfaceProps, 'path' | 'navigate' | 'back'>): React.JSX.Element {
  const p = prefs.use();
  const [levels, setLevels] = useState(false);
  const page = path.replace(/^\/settings\/?/, '').split('?')[0];
  const go = (to: string) => () => navigate(`/settings/${to}`);

  if (page === 'about') return <About back={back} />;
  return (
    <Activity title='Termux Settings' back={back}>
      {page === 'termux' ? (
        <>
          <Preference
            title='Debugging'
            summary='Preferences for debugging'
            onClick={go('termux/debugging')}
          />
          <Preference title='Terminal I/O' summary='Preferences for terminal I/O' onClick={go('termux/io')} />
          <Preference
            title='Terminal View'
            summary='Preferences for terminal view'
            onClick={go('termux/view')}
          />
        </>
      ) : page === 'termux/debugging' ? (
        <>
          <Category>Logging</Category>
          <Preference title='Log Level' summary={p.logLevel} onClick={() => setLevels(true)} />
          <SwitchPreference
            title='Terminal View Key Logging'
            on={p.keyLogging}
            whenOff='Logs will not have entries for terminal view keys. (Default)'
            whenOn='Logcat logs will have entries for terminal view keys. These are very verbose and should be disabled under normal circumstances or will cause performance issues.'
            onChange={(on) => prefs.set((s) => void (s.keyLogging = on))}
          />
          <SwitchPreference
            title='Plugin Error Notifications'
            on={p.pluginErrors}
            whenOff='Disable flashes and notifications for plugin errors.'
            whenOn='Show flashes and notifications for plugin errors. (Default)'
            onChange={(on) => prefs.set((s) => void (s.pluginErrors = on))}
          />
          <SwitchPreference
            title='Crash Report Notifications'
            on={p.crashReports}
            whenOff='Disable notifications for crash reports.'
            whenOn='Show notifications for crash reports. (Default)'
            onChange={(on) => prefs.set((s) => void (s.crashReports = on))}
          />
        </>
      ) : page === 'termux/io' ? (
        <>
          <Category>Keyboard</Category>
          <SwitchPreference
            title='Soft Keyboard Enabled'
            on={p.softKeyboard}
            whenOff='Soft keyboard will be disabled.'
            whenOn='Soft keyboard will be enabled. (Default)'
            onChange={(on) => prefs.set((s) => void (s.softKeyboard = on))}
          />
          <SwitchPreference
            title='Soft Keyboard Only If No Hardware'
            on={p.softKeyboardOnlyWithoutHardware}
            whenOff='Soft keyboard will be enabled even if hardware keyboard is connected. (Default)'
            whenOn='Soft keyboard will be enabled only if no hardware keyboard is connected.'
            onChange={(on) => prefs.set((s) => void (s.softKeyboardOnlyWithoutHardware = on))}
          />
        </>
      ) : page === 'termux/view' ? (
        <>
          <Category>View</Category>
          <SwitchPreference
            title='Terminal Margin Adjustment'
            on={p.marginAdjustment}
            whenOff='Terminal margin adjustment will be disabled.'
            whenOn='Terminal margin adjustment will be enabled. It will try to keep the terminal above the soft keyboard. (Default)'
            onChange={(on) => prefs.set((s) => void (s.marginAdjustment = on))}
          />
        </>
      ) : (
        <>
          <Preference title='Termux' summary='Preferences for Termux app' onClick={go('termux')} />
          <Preference title='About' onClick={go('about')} />
        </>
      )}
      {levels && <LogLevelDialog onClose={() => setLevels(false)} />}
    </Activity>
  );
}
