import { toast } from '@/os/api';
import { addEvent, calendar, editEvent, removeEvent, restoreEvent } from '../../engine/calendar/calendar';
import { addDays, deviceZone, momentOf } from '../../engine/time';
import { choose } from '../kit';
import { formOf, inputOf } from './form';
import type { Occurrence, Scope } from '../../engine/calendar/calendar';
import type { Form } from './form';

/** Which days of a repeating event are meant. */
async function scopeOf(o: Occurrence, verb: 'Edit' | 'Delete'): Promise<Scope | undefined> {
  if (!o.event.rule) return 'all';
  const word = o.event.kind;
  return choose<Scope>({
    title: `${verb} recurring ${word}`,
    value: 'this',
    options: [
      { label: `This ${word}`, value: 'this' },
      { label: `This and following ${word}s`, value: 'following' },
      { label: `All ${word}s`, value: 'all' }
    ]
  });
}

/** Stores a form; `o` is the time it was opened on. Resolves with whether it was saved. */
export async function save(form: Form, o?: Occurrence): Promise<boolean> {
  const word = form.kind === 'task' ? 'Task' : 'Event';
  const outside = form.guests.filter(
    ({ actorId, email }) => !actorId && !o?.event.guests?.some((g) => g.email === email)
  ).length;
  const input = inputOf(form, o?.event);
  if (!o) {
    addEvent(input);
    toast(
      outside
        ? `${word} saved. Nothing is sent to ${outside === 1 ? 'the address' : `the ${outside} addresses`} outside your contacts`
        : form.guests.length
          ? 'Event saved. Invitations sent'
          : `${word} saved`
    );
    return true;
  }
  const ruleChanged = JSON.stringify(form.rule) !== JSON.stringify(o.event.rule);
  const scope = ruleChanged && !o.event.rule ? 'all' : await scopeOf(o, 'Edit');
  if (!scope) return false;
  editEvent(o.event.id, o.ruleDay, input, scope);
  toast(`${word} saved`);
  return true;
}

export async function moveTo(o: Occurrence, day: string, start: number, length: number): Promise<void> {
  const form = formOf(o);
  // Dragged on the grid of this phone's time zone.
  const zone = deviceZone();
  const startsAt = momentOf(day, start, zone);
  const endsAt = momentOf(addDays(day, Math.floor((start + length) / 1440)), (start + length) % 1440, zone);
  const before = calendar.get().events[o.event.id];
  const scope = await scopeOf(o, 'Edit');
  if (!scope || !before) return;
  const saved = editEvent(o.event.id, o.ruleDay, { ...inputOf(form, o.event), startsAt, endsAt }, scope);
  toast('Event saved', {
    label: 'Undo',
    run: () =>
      calendar.set((s) => {
        if (saved.id !== before.id) delete s.events[saved.id];
        s.events[before.id] = before;
      })
  });
}

export async function remove(o: Occurrence): Promise<boolean> {
  const scope = await scopeOf(o, 'Delete');
  if (!scope) return false;
  const before = calendar.get().events[o.event.id];
  removeEvent(o.event.id, o.ruleDay, scope);
  toast(o.kind === 'task' ? 'Task deleted' : 'Event deleted', {
    label: 'Undo',
    run: () => {
      if (calendar.get().events[before.id]) calendar.set((s) => void (s.events[before.id] = before));
      else restoreEvent(before.id);
    }
  });
  return true;
}
