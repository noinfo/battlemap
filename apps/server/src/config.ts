import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (Number.isNaN(value)) throw new Error(`Environment variable ${name} must be an integer`);
  return value;
}

export const config = {
  /** Uberspace web backends require listening on 0.0.0.0. */
  host: process.env['HOST'] ?? '0.0.0.0',
  port: intFromEnv('PORT', 3000),
  /** Where room documents (and later uploads) are stored. */
  dataDir: path.resolve(process.env['DATA_DIR'] ?? path.join(repoRoot, 'data')),
  /** Built Angular client; served as static files with SPA fallback. */
  clientDir: path.resolve(
    process.env['CLIENT_DIR'] ?? path.join(repoRoot, 'apps/client/dist/client/browser'),
  ),
  /** Debounce for writing a changed room to disk. */
  saveDebounceMs: intFromEnv('SAVE_DEBOUNCE_MS', 1000),
  /** Upper bound: a busy room is written at least this often. */
  saveMaxWaitMs: intFromEnv('SAVE_MAX_WAIT_MS', 5000),
  /** Ping interval; also keeps connections alive through proxies with idle timeouts. */
  pingIntervalMs: intFromEnv('PING_INTERVAL_MS', 25000),
  /** Invite gate (D20). AUTH=off only for local development; never set it on the server. */
  authEnabled: process.env['AUTH'] !== 'off',
  /** Secure flag on the session cookie: on in production (HTTPS), off for http://localhost. */
  secureCookies:
    (process.env['SECURE_COOKIES'] ?? String(process.env['NODE_ENV'] === 'production')) === 'true',
  /** Base of the invite links the command line prints. */
  publicUrl: process.env['PUBLIC_URL'] ?? `http://localhost:${intFromEnv('PORT', 3000)}`,
} as const;
