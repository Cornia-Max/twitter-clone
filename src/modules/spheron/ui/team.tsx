import { useState } from 'react';
import { MailPlus, Pencil, Trash2, UserPlus } from 'lucide-react';
import { HOUR, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { Avatar } from '@/ui/avatar';
import { plural } from '@/ui/format';
import { renameTeam, team } from '../engine/account';
import { invite, removeMember, revokeInvite, setRole } from '../engine/invites';
import { Badge, Field, IconButton, Input, Modal, Outline, Primary, Select } from './kit/controls';
import { Box, Eyebrow, PageHead, Panel } from './kit/panel';
import { day } from './labels';
import type { Member } from '../engine/account';

type Assignable = 'admin' | 'member';
const ROLES: { value: Assignable; label: string }[] = [
  { value: 'member', label: 'Member' },
  { value: 'admin', label: 'Admin' }
];

function InviteDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const [email, setEmail] = useState('');
  const [role, setRoleTo] = useState<Assignable>('member');
  const [error, setError] = useState<string | null>(null);
  const send = (): void => {
    const result = invite(email, role);
    if (!result.ok) return setError(result.message ?? 'The invitation could not be sent.');
    toast('Invitation sent');
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title='Invite a member'
      hint='They get an email with a link that works for 7 days and appear here once they accept.'
      footer={
        <>
          <Outline className='h-9' onClick={onClose}>
            Cancel
          </Outline>
          <Primary onClick={send}>Send Invite</Primary>
        </>
      }
    >
      <div className='grid gap-4'>
        <Field label='Email address' error={error}>
          {(props) => (
            <Input
              {...props}
              autoFocus
              type='email'
              value={email}
              placeholder='teammate@example.com'
              onChange={(event) => {
                setEmail(event.target.value);
                setError(null);
              }}
              onKeyDown={(event) => event.key === 'Enter' && send()}
            />
          )}
        </Field>
        <Field
          label='Role'
          hint={
            role === 'admin'
              ? 'Admins manage members, billing and every instance.'
              : 'Members deploy and manage instances and see billing.'
          }
        >
          {({ id }) => <Select id={id} label='Role' value={role} onChange={setRoleTo} options={ROLES} />}
        </Field>
      </div>
    </Modal>
  );
}

export function Team(): React.JSX.Element {
  const now = useNow(HOUR);
  const { name, createdAt, members, invitations } = team.use((s) => s);
  const [inviting, setInviting] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  return (
    <>
      <PageHead
        title='Team'
        hint='Credits, SSH keys, volumes and instances are shared by everybody on the team.'
        aside={
          <Primary icon={<UserPlus size={14} />} onClick={() => setInviting(true)}>
            Invite Member
          </Primary>
        }
      />
      <Panel pattern='grid' className='mt-7 flex items-center gap-4 p-5'>
        <span
          aria-hidden
          className='grid size-12 shrink-0 place-items-center bg-(--accent) font-mono text-xl text-white'
        >
          {name[0]?.toUpperCase()}
        </span>
        <div className='min-w-0 flex-1'>
          <h2 className='truncate font-mono text-lg font-bold'>{name}</h2>
          <p className='mt-0.5 text-xs text-(--muted)'>
            {plural(members.length, 'member')} · created {day(createdAt)}
          </p>
        </div>
        <Outline icon={<Pencil size={12} />} onClick={() => setRenaming(name)}>
          Rename
        </Outline>
      </Panel>
      <Panel className='mt-4 p-4 @2xl:p-[22px]'>
        <Eyebrow>People</Eyebrow>
        <h3 className='mt-1.5 border-b border-(--hair) pb-4 font-mono text-base font-bold'>Members</h3>
        <ul className='mt-4 grid gap-2.5'>
          {members.map((member) => (
            <li key={member.id}>
              <Box className='flex flex-wrap items-center gap-x-3.5 gap-y-3 p-3.5'>
                <Avatar name={member.name} src={member.avatarUrl} size={34} />
                <div className='min-w-0 flex-1 basis-40'>
                  <p className='truncate text-[14px]'>
                    {member.name}
                    {!member.actorId && <span className='text-(--muted)'> (you)</span>}
                  </p>
                  <p className='truncate text-xs text-(--muted)'>{member.email}</p>
                </div>
                <span className='text-xs text-(--muted)'>Joined {day(member.joinedAt)}</span>
                {member.role === 'owner' ? (
                  <Badge tone='blue'>Owner</Badge>
                ) : (
                  <>
                    <Select
                      label={`Role of ${member.name}`}
                      className='h-8 w-28'
                      value={member.role}
                      onChange={(role) => setRole(member.id, role)}
                      options={ROLES}
                    />
                    <IconButton
                      label={`Remove ${member.name}`}
                      className='text-(--bad)'
                      onClick={() => setRemoving(member)}
                    >
                      <Trash2 size={14} />
                    </IconButton>
                  </>
                )}
              </Box>
            </li>
          ))}
        </ul>
      </Panel>
      {invitations.length > 0 && (
        <Panel className='mt-4 p-4 @2xl:p-[22px]'>
          <Eyebrow>Invitations</Eyebrow>
          <ul className='mt-4 grid gap-2.5'>
            {invitations.map((item) => {
              const open = item.expiresAt > now;
              return (
                <li key={item.id}>
                  <Box
                    mark={open ? 'amber' : 'grey'}
                    className='flex flex-wrap items-center gap-x-3.5 gap-y-2 p-3.5 pl-5'
                  >
                    <MailPlus aria-hidden size={15} className='text-(--muted)' />
                    <span className='min-w-0 flex-1 basis-40 truncate text-[13px]'>{item.email}</span>
                    <Badge tone='line'>{item.role}</Badge>
                    <span className='text-xs text-(--muted)'>
                      {open ? `Open until ${day(item.expiresAt)}` : `Expired ${day(item.expiresAt)}`}
                    </span>
                    <Outline onClick={() => revokeInvite(item.id)}>{open ? 'Revoke' : 'Remove'}</Outline>
                  </Box>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
      <Modal
        open={renaming !== null}
        onClose={() => setRenaming(null)}
        title='Rename team'
        footer={
          <>
            <Outline className='h-9' onClick={() => setRenaming(null)}>
              Cancel
            </Outline>
            <Primary
              disabled={!renaming?.trim()}
              onClick={() => {
                if (renaming) renameTeam(renaming);
                setRenaming(null);
              }}
            >
              Save
            </Primary>
          </>
        }
      >
        <Field label='Team name'>
          {(props) => (
            <Input
              {...props}
              autoFocus
              value={renaming ?? ''}
              maxLength={50}
              onChange={(event) => setRenaming(event.target.value)}
            />
          )}
        </Field>
      </Modal>
      <Modal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title='Remove member'
        hint={`${removing?.name} can no longer see or use this team. Instances keep running.`}
        footer={
          <>
            <Outline className='h-9' onClick={() => setRemoving(null)}>
              Cancel
            </Outline>
            <Outline
              danger
              className='h-9'
              onClick={() => {
                if (removing) removeMember(removing.id);
                setRemoving(null);
              }}
            >
              Remove
            </Outline>
          </>
        }
      />
    </>
  );
}
