import { createHash } from 'node:crypto';

const failedStatuses = new Set(['failed', 'declined', 'cancelled', 'canceled']);

export function isFailedCommand(item) {
  return item?.type === 'commandExecution' && (
    failedStatuses.has(item.status) || item.success === false || Boolean(item.failure) ||
    (Number.isInteger(item.exitCode) && item.exitCode !== 0)
  );
}

function commandKey(command) {
  const normalized = String(command || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  return createHash('sha256').update(normalized).digest('hex');
}

/**
 * Stops a model that is repeatedly submitting failed shell commands.
 * One correction is allowed for an identical command. A short run of
 * unrelated failures is also stopped before it becomes an expensive loop.
 */
export function createCommandFailureGuard({ sameLimit = 2, consecutiveLimit = 4 } = {}) {
  const counts = new Map();
  let consecutive = 0;
  return {
    observe(item) {
      if (item?.type !== 'commandExecution' || item.status === 'inProgress') return;
      const key = commandKey(item.command);
      if (!isFailedCommand(item)) {
        consecutive = 0;
        if (key) counts.delete(key);
        return;
      }
      consecutive++;
      const count = key ? (counts.get(key) || 0) + 1 : 0;
      if (key) counts.set(key, count);
      if ((key && count >= sameLimit) || consecutive >= consecutiveLimit) {
        return { count, consecutive };
      }
    },
    reset() {
      counts.clear();
      consecutive = 0;
    },
  };
}
