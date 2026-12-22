import { useState } from 'react';
import { DAY } from '@/kernel/clock';
import { toast } from '@/os/api';
import { count } from '@/ui/format';
import { useEdgeTraffic } from '../engine/analytics';
import { changeSite } from '../engine/zones';
import { Button, Card, Field, Input, Modal, Note, Setting, Switch } from '../kit';
import { Page } from '../shell';
import { Activation, Fact } from './overview';
import type { Site } from '../engine/state';
import type { Go } from '../shell';

function RuleDialog({ site, onClose }: { site: Site; onClose: () => void }): React.JSX.Element {
  const [path, setPath] = useState(site.rateLimit?.path ?? '/api');
  const [requests, setRequests] = useState(String(site.rateLimit?.requests ?? 20));
  const [tried, setTried] = useState(false);
  const wrongPath = path.trim().startsWith('/') ? null : 'A path begins with a slash.';
  const amount = Number(requests);
  const wrongAmount =
    Number.isInteger(amount) && amount >= 1 && amount <= 100_000 ? null : 'Enter a number from 1 to 100,000.';
  return (
    <Modal
      title={site.rateLimit ? 'Edit rate limiting rule' : 'Create rate limiting rule'}
      onClose={onClose}
      action='Deploy'
      onAction={() => {
        setTried(true);
        if (wrongPath || wrongAmount) return;
        changeSite(
          site.id,
          { rateLimit: { path: path.trim(), requests: amount } },
          `Rate limiting rule saved (${path.trim()})`
        );
        toast('Rule deployed');
        onClose();
      }}
    >
      <Field label='URI Path starts with' error={tried ? wrongPath : null}>
        {(id) => <Input id={id} value={path} maxLength={200} onChange={(e) => setPath(e.target.value)} />}
      </Field>
      <Field
        label='Requests per IP address in 10 seconds'
        hint='Whoever sends more is blocked for 10 seconds.'
        error={tried ? wrongAmount : null}
      >
        {(id) => (
          <Input id={id} inputMode='numeric' value={requests} onChange={(e) => setRequests(e.target.value)} />
        )}
      </Field>
    </Modal>
  );
}

export function SecurityPage({ site, go }: { site: Site; go: Go }): React.JSX.Element {
  const { totals } = useEdgeTraffic(site, DAY, 24);
  const [editing, setEditing] = useState(false);
  const proxied = site.records.some((r) => r.proxied);
  const { rateLimit, underAttack = false } = site;
  return (
    <Page title='Security' text='What Cloudflare does with requests before they reach your server.'>
      {site.status !== 'active' && <Activation site={site} go={go} />}
      {site.status === 'active' && !proxied && (
        <Note kind='warning'>
          No record is proxied, so nothing on this page has an effect. Turn on the orange cloud of a record
          first.
        </Note>
      )}
      <Card className='grid grid-cols-2 gap-6 p-5'>
        <Fact label='Mitigated by Cloudflare' value={count(totals.mitigated)} note='Last 24 hours' />
        <Fact label='Served' value={count(totals.requests)} note='Last 24 hours' />
      </Card>
      <Setting
        title="I'm Under Attack mode"
        text='Shows every visitor a check for some seconds before the site opens. API calls and scripts from elsewhere are stopped.'
        side={
          <Switch
            on={underAttack}
            label="I'm Under Attack mode"
            onChange={(on) => {
              changeSite(site.id, { underAttack: on }, `Under Attack mode turned ${on ? 'on' : 'off'}`);
              toast(`Under Attack mode is ${on ? 'on' : 'off'}`);
            }}
          />
        }
      />
      <Setting
        title='Rate limiting rules'
        text={
          rateLimit
            ? `${count(rateLimit.requests)} requests per 10 seconds and IP address on paths that start with ${rateLimit.path}. Then block for 10 seconds.`
            : 'Limit how often one IP address may ask for a path. The Free plan contains one rule.'
        }
        side={
          rateLimit ? (
            <div className='flex gap-2'>
              <Button onClick={() => setEditing(true)}>Edit</Button>
              <Button
                className='text-(--red)!'
                onClick={() => {
                  changeSite(site.id, { rateLimit: undefined }, 'Rate limiting rule deleted');
                  toast('Rule deleted');
                }}
              >
                Delete
              </Button>
            </div>
          ) : (
            <Button look='primary' onClick={() => setEditing(true)}>
              Create rule
            </Button>
          )
        }
      />
      <Setting
        title='DDoS protection'
        text='Always on and unmetered for proxied records, on every plan. Floods are stopped at our network and never reach your server.'
      />
      {editing && <RuleDialog site={site} onClose={() => setEditing(false)} />}
    </Page>
  );
}
