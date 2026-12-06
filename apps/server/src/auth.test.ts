import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { IncomingMessage } from 'node:http';
import { runAuthCommand } from './auth-cli.js';
import { AuthStore, peopleFile, readPeople, sessionsFile, SESSION_COOKIE } from './auth-store.js';
import { clientAddress, inlineScriptHashes, isSameOrigin } from './security.js';

const URL_BASE = 'https://battlemap.example';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'battlemap-auth-'));
  const cli = (...args: string[]) => runAuthCommand(args, dir, URL_BASE);
  const tokenOf = (output: string) => output.match(/\?k=([\w-]+)/)?.[1] ?? '';
  const cookie = (sessionId: string) => `other=1; ${SESSION_COOKIE}=${sessionId}`;
  return { dir, cli, tokenOf, cookie };
}

test('an invite link opens a session; only hashes are stored', () => {
  const { dir, cli, tokenOf, cookie } = setup();
  const token = tokenOf(cli('add', 'Ana'));
  const store = new AuthStore(dir, 0);

  assert.equal(store.join('wrong-token'), undefined, 'unknown link refused');
  const joined = store.join(token);
  assert.ok(joined, 'valid link accepted');
  assert.equal(store.resolve(cookie(joined.sessionId))?.person.name, 'Ana');
  assert.equal(store.join(token)?.person.name, 'Ana', 'the link works again (second device)');

  store.save();
  const files =
    fs.readFileSync(peopleFile(dir), 'utf8') + fs.readFileSync(sessionsFile(dir), 'utf8');
  assert.ok(!files.includes(token), 'raw invite token not stored');
  assert.ok(!files.includes(joined.sessionId), 'raw session id not stored');
  // A restarted server still knows the session.
  assert.equal(new AuthStore(dir).resolve(cookie(joined.sessionId))?.person.name, 'Ana');
});

test('a restart with an unreadable people file keeps everyone signed in', () => {
  const { dir, cli, tokenOf, cookie } = setup();
  const store = new AuthStore(dir, 0);
  const ana = store.join(tokenOf(cli('add', 'Ana')))!;
  store.save();
  const good = fs.readFileSync(peopleFile(dir), 'utf8');

  fs.writeFileSync(peopleFile(dir), '{ "people": [ broken');
  const restarted = new AuthStore(dir);
  assert.equal(restarted.resolve(cookie(ana.sessionId)), undefined, 'nobody gets in meanwhile');
  restarted.save(); // e.g. on shutdown

  fs.writeFileSync(peopleFile(dir), good);
  assert.equal(new AuthStore(dir).resolve(cookie(ana.sessionId))?.person.name, 'Ana');
});

test('each person keeps one room list, most recent first, across restarts', () => {
  const { dir, cli, tokenOf } = setup();
  const store = new AuthStore(dir, 0);
  const ana = store.join(tokenOf(cli('add', 'Ana')))!.person;
  const bo = store.join(tokenOf(cli('add', 'Bo')))!.person;

  store.recordVisit(ana.id, 'cave');
  store.recordVisit(ana.id, 'tower');
  store.recordVisit(ana.id, 'cave'); // again: moves to the top, no duplicate
  store.recordVisit(bo.id, 'tower');
  const ids = (personId: string, s = store) => s.roomsOf(personId).map((v) => v.roomId);
  assert.deepEqual(ids(ana.id), ['cave', 'tower']);
  assert.deepEqual(ids(bo.id), ['tower'], 'lists are per person');

  store.setGm(ana.id, 'tower', true);
  store.recordVisit(ana.id, 'tower'); // a later visit keeps the GM flag
  store.setGm(ana.id, 'keep', true); // GM in a room not visited yet: added to the list
  assert.deepEqual(
    store.roomsOf(ana.id).map((v) => [v.roomId, v.gm ?? false]),
    [
      ['keep', true],
      ['tower', true],
      ['cave', false],
    ],
  );
  store.setGm(ana.id, 'keep', false);
  assert.equal(store.roomsOf(ana.id)[0]?.gm, undefined, 'leaving GM forgets the flag');

  store.forgetRoom(ana.id, 'cave');
  store.forgetRoom(ana.id, 'keep');
  assert.deepEqual(ids(ana.id), ['tower']);
  store.save();
  assert.deepEqual(ids(ana.id, new AuthStore(dir)), ['tower'], 'kept after a restart');
  assert.equal(new AuthStore(dir).roomsOf(ana.id)[0]?.gm, true, 'GM flag kept too');
});

test('--email prints the link inside a filled-in email', () => {
  const { cli, tokenOf } = setup();
  const output = cli('add', 'Ana', 'Maria', '--email');
  const token = tokenOf(output);
  assert.match(output, /^Invited Ana Maria\./, 'the flag is not part of the name');
  assert.match(output, /Hello Ana Maria,/);
  assert.equal(output.split(`/join?k=${token}`).length - 1, 2, 'link above and inside the email');
  assert.match(output, new RegExp(`go to ${URL_BASE} as usual`));
  assert.doesNotMatch(output, /\[/, 'no placeholders left');
  assert.match(cli('rotate', 'ana maria', '--email'), /Hello Ana Maria,/);
});

test('no cookie, an unknown or tampered cookie gets nothing', () => {
  const { dir, cli, tokenOf, cookie } = setup();
  const store = new AuthStore(dir, 0);
  const { sessionId } = store.join(tokenOf(cli('add', 'Ana')))!;
  assert.equal(store.resolve(undefined), undefined);
  assert.equal(store.resolve('other=1'), undefined);
  const last = sessionId.at(-1) === 'A' ? 'B' : 'A';
  assert.equal(store.resolve(cookie(sessionId.slice(0, -1) + last)), undefined);
});

test('rotate, logout and revoke from the command line reach the running server', () => {
  const { dir, cli, tokenOf, cookie } = setup();
  const anaToken = tokenOf(cli('add', 'Ana'));
  const boToken = tokenOf(cli('add', 'Bo', '--admin'));
  const store = new AuthStore(dir, 0);
  const ana = store.join(anaToken)!;
  const bo = store.join(boToken)!;
  const anaHash = store.resolve(cookie(ana.sessionId))!.session.hash;

  const newToken = tokenOf(cli('rotate', 'ana'));
  assert.equal(store.join(anaToken), undefined, 'old link stops working');
  assert.ok(store.resolve(cookie(ana.sessionId)), 'signed-in devices stay in');
  const ana2 = store.join(newToken)!;
  assert.ok(ana2, 'new link works');

  cli('logout', 'Ana');
  assert.equal(store.resolve(cookie(ana.sessionId)), undefined, 'logout ends sessions');
  assert.equal(store.isSessionValid(anaHash), false, 'open connections are found too');
  assert.ok(store.join(newToken), 'link still works after logout');

  cli('revoke', 'Ana');
  assert.equal(store.join(newToken), undefined, 'revoked link refused');
  assert.ok(store.resolve(cookie(bo.sessionId)), 'others are not affected');

  cli('unrevoke', 'Ana');
  assert.ok(store.join(newToken), 'let in again');
  assert.equal(readPeople(dir).find((p) => p.name === 'Bo')?.admin, true);
});

test('command line mistakes are explained', () => {
  const { cli } = setup();
  cli('add', 'Ana');
  assert.throws(() => cli('add', 'ana'), /exists already/);
  assert.throws(() => cli('revoke', 'Nobody'), /Nobody called/);
  assert.throws(() => cli('add'), /1–40/);
  assert.match(cli('help'), /auth add/);
});

test('a missing people file lets nobody in', () => {
  const { dir } = setup();
  const store = new AuthStore(dir, 0);
  assert.equal(store.join(''), undefined);
  assert.equal(store.resolve(`${SESSION_COOKIE}=x`), undefined);
});

const req = (headers: Record<string, string>, remote = '10.0.0.1') =>
  ({ headers, socket: { remoteAddress: remote } }) as unknown as IncomingMessage;

test('the client address is the last X-Forwarded-For entry (the one nginx adds)', () => {
  assert.equal(clientAddress(req({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8' })), '5.6.7.8');
  assert.equal(clientAddress(req({})), '10.0.0.1');
});

test('requests from other sites are refused', () => {
  assert.equal(isSameOrigin(req({ host: 'bm.example' })), true, 'no Origin');
  assert.equal(isSameOrigin(req({ host: 'bm.example', origin: 'https://bm.example' })), true);
  assert.equal(isSameOrigin(req({ host: 'bm.example', origin: 'https://evil.example' })), false);
  assert.equal(
    isSameOrigin(
      req({
        host: '127.0.0.1:3800',
        'x-forwarded-host': 'bm.example',
        origin: 'https://bm.example',
      }),
    ),
    true,
    'behind a proxy that rewrites Host',
  );
});

test('CSP hashes cover inline scripts only', () => {
  const html =
    '<script>a()</script><script src="main.js" type="module"></script><script> </script>';
  // sha256("a()") in base64
  assert.deepEqual(inlineScriptHashes(html), [
    "'sha256-qVpDBgj7bpq5hMAcGp3AOc79J3Y1Z4HvySTwKrWDoy4='",
  ]);
});
