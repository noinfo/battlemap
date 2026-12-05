// Helpers for the end-to-end scripts: get past the invite gate (D20) like a real player.
import { execFileSync } from 'node:child_process';

/** Runs the server's command line (`node <entry> auth …`) against a data folder. */
export function authCommand(serverEntry, dataDir, ...args) {
  return execFileSync(process.execPath, [serverEntry, 'auth', ...args], {
    env: { ...process.env, DATA_DIR: dataDir, PUBLIC_URL: 'http://invite.test' },
    encoding: 'utf8',
  });
}

/** Invites someone and opens their link; returns the Cookie header value for that browser. */
export async function inviteAndJoin(serverEntry, dataDir, base, name) {
  const output = authCommand(serverEntry, dataDir, 'add', name);
  const token = output.match(/\?k=([\w-]+)/)?.[1];
  if (!token) throw new Error(`No invite link in: ${output}`);
  const res = await fetch(`${base}/join?k=${token}`, { redirect: 'manual' });
  const cookie = res.headers.get('set-cookie')?.split(';')[0];
  if (res.status !== 302 || !cookie) throw new Error(`Join failed: ${res.status}`);
  return { cookie, token };
}

/** A `ws` WebSocket class that sends the given cookie (for y-websocket's WebSocketPolyfill). */
export function webSocketWithCookie(WebSocket, cookie) {
  return class extends WebSocket {
    constructor(url, protocols) {
      super(url, protocols, { headers: { cookie } });
    }
  };
}
