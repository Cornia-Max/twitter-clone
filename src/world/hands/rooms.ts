import type { Unsubscribe } from '@/contracts/common';
import type { Room } from '@/contracts/hands';

const rooms = new Map<string, Room>();

export function openRoom(room: Room): Unsubscribe {
  rooms.set(room.app, room);
  return () => {
    if (rooms.get(room.app) === room) rooms.delete(room.app);
  };
}
export const roomOf = (app: string): Room | undefined => rooms.get(app);
