import crypto from 'node:crypto';
import { JOIN_PATH } from '@battlemap/shared';
import {
  newToken,
  peopleFile,
  readPeople,
  readSessions,
  sha256,
  writeJsonAtomic,
  type Person,
} from './auth-store.js';

const USAGE = `Manage invited people (D20):
  auth add <name> [--admin] [--email]
                              invite someone; prints their personal link
  auth list                   everyone, with last visit and number of signed-in devices
  auth rotate <name> [--email]
                              new link (the old one stops working; signed-in devices stay in)
  auth logout <name>          sign out all their devices (their link keeps working)
  auth revoke <name>          lock them out: link and all devices stop working
  auth unrevoke <name>        let them in again (with their existing link)
  auth admin <name> on|off    may use the Invites page
Links can't be shown again (only a hash is stored): use rotate for a new one.
--email also prints a ready-to-send email with the link (docs/email-personal-link.md).`;

/**
 * The email for sending a personal link, in plain text to paste into any mail program. Keep it
 * in step with docs/email-personal-link.md.
 */
export function linkEmail(name: string, link: string, publicUrl: string): string {
  return `Subject: Your personal Battlemap link – please keep this email

Hello ${name},

Battlemap is now private. Only people with a personal link can open it. This is your personal link:

${link}

HOW TO START

1. Open the link on the device that you use for Battlemap (computer, tablet or phone).
2. Battlemap opens. Your device can now get in.
3. From now on, go to ${publicUrl.replace(/\/$/, '')} as usual. You do not need the link again on this device.

If you use more than one device, open the link one time on each device.

WHEN YOU NEED THE LINK AGAIN

You will almost never need the link again. You need it only if:

- you use a new device or a different browser,
- you deleted the browser data (cookies) on your device,
- you used a private or incognito window and closed it,
- you did not use Battlemap for more than one year,
- Battlemap shows the message "Battlemap is private".

In these cases, open the link again. Then everything works as before.

KEEP THE LINK SAFE

- Keep this email, or save the link in a safe place (for example in your password manager or your notes).
- The link is only for you. Do not give it to other people. A person with your link can get in as you.
- If you lose the link, or another person got it, tell me. I will send you a new link. The old link then stops working.

QUESTIONS?

If something does not work, reply to this email.

See you at the table!`;
}

/** Runs one command line command. Returns the text to print; throws on mistakes. */
export function runAuthCommand(args: string[], dataDir: string, publicUrl: string): string {
  const [command, ...allRest] = args;
  const email = allRest.includes('--email');
  const rest = allRest.filter((a) => a !== '--email');
  /** The link, and with --email the whole email after it. */
  const send = (name: string, token: string) =>
    email
      ? `${link(token)}\n\n----- email -----\n\n${linkEmail(name, link(token), publicUrl)}`
      : link(token);
  const people = readPeople(dataDir);
  const save = () => writeJsonAtomic(peopleFile(dataDir), { people });
  const link = (token: string) => `${publicUrl.replace(/\/$/, '')}${JOIN_PATH}?k=${token}`;
  const find = (name: string | undefined): Person => {
    const wanted = (name ?? '').trim().toLowerCase();
    const person = people.find((p) => p.name.toLowerCase() === wanted);
    if (!person) throw new Error(`Nobody called "${name ?? ''}". See: auth list`);
    return person;
  };

  switch (command) {
    case 'add': {
      const name = rest
        .filter((a) => a !== '--admin')
        .join(' ')
        .trim();
      if (!name || name.length > 40) throw new Error('Give a name of 1–40 characters.');
      if (people.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
        throw new Error(`"${name}" exists already. Use: auth rotate ${name}`);
      }
      const token = newToken();
      people.push({
        id: `p_${crypto.randomBytes(8).toString('base64url')}`,
        name,
        inviteHash: sha256(token),
        revoked: false,
        sessionsValidAfter: 0,
        admin: rest.includes('--admin'),
        createdAt: Date.now(),
      });
      save();
      return `Invited ${name}. Send this personal link (shown only now):\n${send(name, token)}`;
    }
    case 'list': {
      if (people.length === 0) return 'Nobody is invited yet. Use: auth add <name>';
      const sessions = readSessions(dataDir);
      return people
        .map((p) => {
          const own = sessions.filter(
            (s) => s.personId === p.id && s.createdAt >= p.sessionsValidAfter,
          );
          const last = Math.max(0, ...own.map((s) => s.lastSeenAt));
          const flags = [p.admin ? 'admin' : '', p.revoked ? 'LOCKED OUT' : '']
            .filter(Boolean)
            .join(', ');
          return [
            p.name.padEnd(20),
            `${p.revoked ? 0 : own.length} device(s)`.padEnd(14),
            `last visit ${last ? new Date(last).toISOString().slice(0, 10) : 'never'}`,
            flags && `(${flags})`,
          ]
            .filter(Boolean)
            .join(' ');
        })
        .join('\n');
    }
    case 'rotate': {
      const person = find(rest.join(' '));
      const token = newToken();
      person.inviteHash = sha256(token);
      save();
      return `New link for ${person.name} (the old one no longer works):\n${send(person.name, token)}`;
    }
    case 'logout': {
      const person = find(rest.join(' '));
      person.sessionsValidAfter = Date.now() + 1;
      save();
      return `${person.name} is signed out on all devices. Their link still works.`;
    }
    case 'revoke': {
      const person = find(rest.join(' '));
      person.revoked = true;
      person.sessionsValidAfter = Date.now() + 1;
      save();
      return `${person.name} is locked out. Open rooms close for them within half a minute.`;
    }
    case 'unrevoke': {
      const person = find(rest.join(' '));
      person.revoked = false;
      save();
      return `${person.name} can get in again with their link (or: auth rotate ${person.name}).`;
    }
    case 'admin': {
      const value = rest.at(-1);
      const person = find(rest.slice(0, -1).join(' '));
      if (value !== 'on' && value !== 'off') throw new Error('Use: auth admin <name> on|off');
      person.admin = value === 'on';
      save();
      return `${person.name} is ${person.admin ? 'now' : 'no longer'} an admin.`;
    }
    default:
      return USAGE;
  }
}
