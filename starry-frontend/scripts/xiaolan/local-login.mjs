import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

// A terminal that starts the gateway need not have inherited the desktop CA.
// Only use an explicit per-user setting, never a certificate found by scanning
// a workspace, a plugin or the repository. Keep the system TLS policy intact.
export function desktopCa(dir, env = process.env) {
  const valid = file => typeof file === 'string' && path.isAbsolute(file) && !/[\r\n\0]/.test(file);
  if (env.CODEX_CA_CERTIFICATE) return valid(env.CODEX_CA_CERTIFICATE) ? env.CODEX_CA_CERTIFICATE : null;
  if (!dir) return;
  try {
    const file = JSON.parse(readFileSync(path.join(dir, 'gpt-ca.json'), 'utf8')).path;
    return valid(file) ? file : null;
  } catch (error) {
    if (error.code !== 'ENOENT') return null;
  }
}

// launchOptions strips CODEX_HOME for the personal CLI. Watch the same default
// profile, without opening auth.json or storing account IDs or credentials.
export function loginRevision(file = path.join(homedir(), '.codex', 'auth.json')) {
  let info;
  try { info = statSync(file, { bigint: true, throwIfNoEntry: false }); }
  catch { throw Error('local_login_unreadable'); }
  // Absence is normal for a system credential store. The CLI validates login.
  return info ? [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join('/') : 'absent';
}

export function loginRejected(error) {
  const info = error?.codexErrorInfo ?? error?.data?.codexErrorInfo;
  if (info === 'unauthorized' || error?.code === 401 ||
      (info && typeof info === 'object' && Object.values(info).some(x => x?.httpStatusCode === 401))) return true;
  const message = String(error?.message || '');
  return /\b401\b|\bunauthorized\b|invalidated oauth token|account[ _]id mismatch|please sign in again|not logged in/i.test(message) ||
    /token_revoked|access token could not be refreshed|refresh[_ ]token(?: has been| has| was)?[_ ](?:revoked|reused|expired|invalidated)/i
      .test(error?.code + ' ' + message);
}

// Only the local ChatGPT connection pool follows desktop login changes.
// Keep a whole request on one client, including setup, nested tools and abort.
export class LocalLogin {
  constructor(read = loginRevision) {
    this.read = read;
    this.inUse = new Map();
    this.draining = new Set();
  }

  sync(clients) {
    const revision = this.read();
    const changed = this.revision !== undefined && this.revision !== revision;
    this.revision = revision;
    if (!changed && ![...clients.values()].some(c => c.loginRejected)) return false;
    for (const [key, client] of clients) {
      if (client.options.mode !== 'chatgpt') continue;
      clients.delete(key);
      this.draining.add(client);
    }
    this.collect();
    return true;
  }

  async use(client, task) {
    this.inUse.set(client, (this.inUse.get(client) || 0) + 1);
    try {
      return await task();
    } catch (error) {
      // A token can be revoked after dispatch, or live only in the OS keyring.
      // Discard this generation on the NEXT request. Never replay a turn.
      if (client.options.mode === 'chatgpt' && loginRejected(error)) {
        client.loginRejected = true;
        throw Error('local_login_changed');
      }
      throw error;
    } finally {
      const count = this.inUse.get(client) - 1;
      if (count) this.inUse.set(client, count);
      else this.inUse.delete(client);
      this.collect();
    }
  }

  collect(force = false) {
    for (const client of this.draining) {
      if (!force && (this.inUse.has(client) || client.connecting || client.pending.size || client.threads.size)) continue;
      this.draining.delete(client);
      client.close();
    }
  }
}
