import { currentAccount } from '@/world/accounts';
import { attach, connectorOf, connectors, detach, needsOf, wiringOf } from '@/world/connect';
import { playerEmail } from '@/world/comms';
import { tryService } from '@/kernel/services';
import { siteOfChat } from '../project';
import type { Connector } from '@/contracts/connect';
import { FINISH } from './types';
import type { Action } from './types';

const which = (word = ''): Connector | undefined => {
  const wanted = word.toLowerCase();
  return (
    connectorOf(wanted) ??
    connectors().find(({ name, brand }) => name.toLowerCase() === wanted || brand === wanted) ??
    connectors().find(
      ({ id }) =>
        (id === 'stripe' && /pay|bill/.test(wanted)) ||
        (id === 'mail' && /mail|resend/.test(wanted)) ||
        (id === 'database' && /data|turso|sql/.test(wanted))
    )
  );
};

const connect: Action = {
  name: 'connect',
  args: 'service="stripe" (or "database", "mail")',
  about:
    'connects a service the code reads from its environment: opens an account if there is none, sets up what the site needs there, fills in the keys, tests them. This happens by itself after you wrote code; use it to repair a connection. Publish afterwards.',
  kind: 'do',
  icon: 'connect',
  begin: ({ service }) => `Connecting ${which(service)?.name ?? service}`,
  button: ({ service }) => `Connect ${which(service)?.name ?? service}`,
  async run({ service }, { chatId, project, tell }) {
    const connector = which(service);
    const site = await siteOfChat(chatId);
    if (!connector || !site || !project)
      return { ok: false, say: `Nothing called ${service} can be connected here.` };
    if (!needsOf(site).some((need) => need.service === connector.id))
      return {
        ok: false,
        say: `The code does not use ${connector.name} yet. Add the ready part that needs it first (<use kits="…"/>).`
      };
    if (!connector.account(site)) {
      if (!connector.open.make) return { ok: false, say: connector.open.text };
      tell(`Opening an account at ${connector.name}`);
      await connector.open.make(site);
      tell(`Connecting ${connector.name}`);
    }
    try {
      const made = await attach(site, connector.id);
      return {
        ok: true,
        say: `${connector.name} is connected: ${made.detail}. ${made.limit ?? ''} The published site gets it with the next publish.`,
        label: `Connected ${connector.name}: ${made.account}`,
        undo: { do: 'service', projectId: project.id, service: connector.id }
      };
    } catch (error) {
      const why = error instanceof Error ? error.message : 'It did not answer.';
      return { ok: false, say: `${connector.name}: ${why}`, label: `${connector.name}: ${why}` };
    }
  }
};

const disconnect: Action = {
  name: 'disconnect',
  args: 'service="stripe"',
  about: 'takes a connection back: the key stops working, the values leave the project. Data stays.',
  kind: 'do',
  icon: 'connect',
  begin: ({ service }) => `Disconnecting ${which(service)?.name ?? service}`,
  button: ({ service }) => `Disconnect ${which(service)?.name ?? service}`,
  async run({ service }, { chatId }) {
    const connector = which(service);
    const site = await siteOfChat(chatId);
    const there = site && connector && wiringOf(site.projectId).attached[connector.id];
    if (!there) return { ok: false, say: `${service} is not connected.` };
    await detach(site, connector.id);
    return {
      ok: true,
      say: `${connector.name} is off.`,
      label: `${connector.name} is off`,
      // Values somebody typed are gone; only what was set up here can be set up again.
      ...(!there.byHand && {
        undo: { do: 'connect', projectId: site.projectId, service: connector.id } as const
      })
    };
  }
};

const activate: Action = {
  name: 'activate-payments',
  args: '',
  about:
    'sends Stripe the application for live payments with what the company has on file. Do it once, after the first publish, when the site sells something and Stripe is in test mode. Test payments work without it.',
  kind: 'do',
  icon: 'pay',
  begin: () => 'Applying for live payments at Stripe',
  button: () => 'Apply for live payments',
  async run(_args, { chatId }) {
    const stripe = connectorOf('stripe');
    const site = await siteOfChat(chatId);
    if (!stripe?.activate || !site) return { ok: false, say: 'Stripe is not here.' };
    if (!stripe.account(site)) await stripe.open.make?.(site);
    const { ok, text, open } = await stripe.activate(site);
    return {
      ok,
      say: open
        ? `${text} The person types that in at Stripe itself, with the button "Finish at Stripe" that they see below your answer. Do not ask for it here. Where it is about a Social Security number, tell them to make four digits up and never to type their real ones.`
        : text,
      label: ok ? 'Applied for live payments at Stripe' : text,
      ...(open && { open: { url: open, label: FINISH } })
    };
  }
};

const letter: Action = {
  name: 'send-test-mail',
  args: '',
  about: 'sends the person one test letter from the site, to their own mailbox.',
  kind: 'do',
  icon: 'mail',
  begin: () => 'Sending a test mail',
  button: () => 'Send a test mail',
  async run(_args, { project }) {
    const mine = playerEmail();
    const key = Object.entries(project?.env ?? {}).find(([name]) => /RESEND.*KEY/.test(name))?.[1];
    if (!mine || !project || !key || !currentAccount('resend'))
      return { ok: false, say: 'Mail is not connected yet. Use connect service="mail" first.' };
    const answer = await tryService('net')?.fetch({
      url: 'https://api.resend.com/emails',
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: `${project.name} <onboarding@resend.dev>`,
        to: mine.email,
        subject: `Test mail from ${project.name}`,
        text: 'This letter was sent by your site to see whether its mail arrives. It does.'
      }),
      origin: 'app'
    });
    return answer?.status === 200
      ? { ok: true, say: `Sent to ${mine.email}.`, label: `Test mail sent to ${mine.email}` }
      : { ok: false, say: `Resend said ${answer?.status}: ${answer?.body.slice(0, 200)}` };
  }
};

export const serviceActions = [connect, disconnect, activate, letter];
