import { toast } from '@/os/api';
import { Markdown } from '@/ui/markdown';
import { copyToClipboard } from '@/ui/terminal';
import { saveReport, shareReport } from './report-actions';
import { Activity } from './activity';

export function Report({ text, back }: { text: string; back: () => void }): React.JSX.Element {
  return (
    <Activity
      title='Termux Report Issue'
      back={back}
      actions={[
        { label: 'Share', onSelect: () => shareReport('Termux Report Issue', text) },
        {
          label: 'Copy',
          onSelect: () => void copyToClipboard(text).then(() => toast('Copied to clipboard'))
        },
        { label: 'Save to file', onSelect: () => void saveReport('report_issue_from_transcript', text) }
      ]}
    >
      <Markdown text={text} className='p-2 text-[14px]' />
    </Activity>
  );
}
