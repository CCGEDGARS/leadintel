// Private test coordinator. Only observe the original list. Never issue start,
// resume, call a provider, relax a limit or authorize a Buyers request.
const stopped = Symbol('observation stopped');
async function bounded(fn, args, signal, ms) {
  const local = new AbortController();
  const abort = () => local.abort();
  let timer;
  const stop = new Promise(resolve => {
    local.signal.addEventListener('abort', () => resolve(stopped), {once:true});
    signal?.addEventListener('abort', abort, {once:true});
    timer = setTimeout(abort, Math.max(1, Math.min(ms, 2147483647)));
  });
  try {
    if (signal?.aborted) return stopped;
    return await Promise.race([stop, fn({...args, signal:local.signal})]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export async function observeCompanies({listId, workspaceId, read, waitForCheckpoint,
  deadline, maxChecks = 12, now = Date.now, signal}) {
  if (typeof listId !== 'string' || !listId.trim() || typeof workspaceId !== 'string' ||
      !workspaceId.trim() || typeof read !== 'function' ||
      typeof waitForCheckpoint !== 'function' || !Number.isSafeInteger(maxChecks) ||
      maxChecks < 1 || maxChecks > 100 || !Number.isFinite(deadline)) {
    throw new TypeError('Expected one scoped list, bounded observation and a deadline');
  }
  let revision = -1, operations = -1, criteria, checked = 0;
  const result = reason => ({reason, checked, revision, operations});
  const stop = () => result(signal?.aborted ? 'canceled' : 'deadline');
  const scope = {workspaceId, listId, deadline};
  while (checked < maxChecks) {
    if (signal?.aborted || now() >= deadline) return stop();
    const snapshot = await bounded(read, scope, signal, deadline - now());
    checked++;
    if (snapshot === stopped || signal?.aborted || now() >= deadline) return stop();
    const list = snapshot?.list;
    if (snapshot?.workspaceId !== workspaceId || list?.id !== listId)
      return result('scope_changed');
    if (!Number.isSafeInteger(list.revision) || list.revision < 0 ||
        !Number.isSafeInteger(list.progress?.operations) || list.progress.operations < 0 ||
        !Number.isSafeInteger(list.criteria?.count) || list.criteria.count < 1)
      return result('unverified_state');
    if (list.revision < revision || list.progress.operations < operations)
      return result('stale_checkpoint');
    const key = JSON.stringify(list.criteria);
    if (criteria !== undefined && criteria !== key) return result('criteria_changed');
    criteria = key;
    revision = list.revision;
    operations = list.progress.operations;
    if (list.status === 'complete') {
      if (list.failureCode || !Array.isArray(list.results) ||
          list.results.length < list.criteria.count ||
          list.progress.count !== list.results.length) return result('unverified_completion');
      return {...result('complete'),list};
    }
    if (!['running','queued'].includes(list.status))
      return result(['incomplete','canceled','failed'].includes(list.status) ? list.status : 'unverified_state');
    if (checked === maxChecks) break;
    const due = list.progress.nextAttemptAt ?? 0;
    if (!Number.isFinite(due) || due < 0) return result('unverified_state');
    if (due >= deadline) return result('deferred');
    const next = await bounded(waitForCheckpoint, {...scope, revision, notBefore:Math.max(now(),due)}, signal, deadline-now());
    if (next === stopped) return stop();
    if (now() < due) return result('deferred');
  }
  return result('pending');
}
