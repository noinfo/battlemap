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
  auth add <name> [--admin]   invite someone; prints their personal link
  auth list                   everyone, with last visit and number of signed-in devices
  auth rotate <name>          new link (the old one stops working; signed-in devices stay in)
  auth logout <name>          sign out all their devices (their link keeps working)
  auth revoke <name>          lock them out: link and all devices stop working
  auth unrevoke <name>        let them in again (with their existing link)
  auth admin <name> on|off    may use the Invites page`;

/** Runs one command line command. Returns the text to print; throws on mistakes. */
export function runAuthCommand(args: string[], dataDir: string, publicUrl: string): string {
  const [command, ...rest] = args;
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
      return `Invited ${name}. Send this personal link (shown only now):\n${link(token)}`;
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
      return `New link for ${person.name} (the old one no longer works):\n${link(token)}`;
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
