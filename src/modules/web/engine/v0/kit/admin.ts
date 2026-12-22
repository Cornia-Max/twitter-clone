/** A page only the owner of the site sees. */

export const ADMIN_ROUTE = (
  billing: boolean
): string => String.raw`import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth';
import { query } from '@/lib/db';
import { ownerEmail } from '@/lib/owner';

export async function GET(request: Request) {
  const user = await currentUser(request).catch(() => undefined);
  if (user?.email !== ownerEmail) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const users = await query(
    ${
      billing
        ? `"SELECT u.id, u.name, u.email, u.created_at, (SELECT s.plan FROM subscriptions s WHERE s.user_id = u.id AND s.status IN ('active', 'trialing', 'paid') ORDER BY s.updated_at DESC LIMIT 1) AS plan FROM users u ORDER BY u.created_at DESC LIMIT 500"`
        : `'SELECT id, name, email, created_at, NULL AS plan FROM users ORDER BY created_at DESC LIMIT 500'`
    }
  );
  return NextResponse.json({ users });
}
`;

export const ADMIN_PAGE = String.raw`'use client';

import { useEffect, useState } from 'react';

type Row = { id: string; name: string; email: string; created_at: number; plan: string | null };

export default function AdminPage() {
  const [users, setUsers] = useState<Row[] | null>(null);
  const [denied, setDenied] = useState(false);
  const [wanted, setWanted] = useState('');
  useEffect(() => {
    fetch('/api/admin')
      .then(async (response) => (response.ok ? setUsers((await response.json()).users) : setDenied(true)))
      .catch(() => setDenied(true));
  }, []);
  if (denied)
    return (
      <main className="mx-auto max-w-md px-5 py-32 text-center">
        <h1 className="font-display text-3xl font-semibold">This page is not for everybody</h1>
        <p className="mt-3 text-muted-foreground">Sign in with the owner’s address to see it.</p>
        <a href="/sign-in?next=/admin" className="mt-6 inline-flex h-11 items-center rounded-lg bg-primary px-5 font-medium text-primary-foreground">Sign in</a>
      </main>
    );
  const shown = users?.filter((user) => (user.name + user.email).toLowerCase().includes(wanted.toLowerCase())) ?? [];
  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Customers</h1>
          <p className="mt-1 text-muted-foreground">
            {users ? users.length + ' accounts, ' + users.filter((user) => user.plan).length + ' with a paid plan' : 'Loading…'}
          </p>
        </div>
        <input
          value={wanted}
          onChange={(event) => setWanted(event.target.value)}
          placeholder="Search"
          aria-label="Search customers"
          className="h-11 rounded-lg border border-border bg-card px-3.5"
        />
      </div>
      <ul className="mt-8 divide-y divide-border rounded-xl border border-border bg-card">
        {shown.map((user) => (
          <li key={user.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-4 text-sm">
            <span className="min-w-40 flex-1 font-medium">{user.name}</span>
            <span className="min-w-52 flex-1 text-muted-foreground">{user.email}</span>
            <span className="w-28 text-muted-foreground">{new Date(user.created_at).toLocaleDateString('en-US')}</span>
            <span className={'rounded-full px-2.5 py-1 text-xs font-medium ' + (user.plan ? 'bg-primary text-primary-foreground' : 'border border-border')}>
              {user.plan ?? 'free'}
            </span>
          </li>
        ))}
        {users && !shown.length && <li className="px-5 py-10 text-center text-muted-foreground">Nobody yet.</li>}
      </ul>
    </main>
  );
}
`;
