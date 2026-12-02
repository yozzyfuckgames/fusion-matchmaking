import { configStore } from '../storage/configStore.js';
import { matchStore } from '../storage/matchStore.js';

function progressSignature(match, status) {
  return [match.state, status?.state ?? 'UNKNOWN', status?.revision ?? '', status?.team1Score ?? '', status?.team2Score ?? '', match.mapResults?.length ?? 0].join('|');
}

export async function inspectMatchWatchdog(match, status, timestamp = new Date()) {
  const settings = (await configStore.get()).matchWatchdog ?? { enabled: true, staleMinutes: 10, cancelMinutes: 25, maxRecoveryAttempts: 2 };
  if (settings.enabled === false || !['KNIFE', 'LIVE', 'MAP_FINISHED'].includes(match.state)) return { action: 'NONE', match };
  const signature = progressSignature(match, status);
  const nowMs = timestamp.getTime();
  if (!match.watchdog) {
    match.watchdog = { signature, lastProgressAt: timestamp.toISOString(), recoveryAttempts: 0 };
    await matchStore.save(match);
    return { action: 'NONE', match };
  }
  const watchdog = match.watchdog;
  if (watchdog.signature !== signature) {
    match.watchdog = { ...watchdog, signature, lastProgressAt: timestamp.toISOString(), recoveryAttempts: 0 };
    await matchStore.save(match);
    return { action: 'NONE', match };
  }
  match.watchdog = watchdog;
  const staleMs = nowMs - Date.parse(watchdog.lastProgressAt);
  const cancelMs = Math.max(settings.staleMinutes + 1, settings.cancelMinutes) * 60_000;
  if (staleMs >= cancelMs) return { action: 'CANCEL', match, staleMinutes: Math.floor(staleMs / 60_000) };
  if (match.state === 'LIVE' && staleMs >= settings.staleMinutes * 60_000 && watchdog.recoveryAttempts < settings.maxRecoveryAttempts) {
    watchdog.recoveryAttempts += 1;
    watchdog.lastRecoveryAt = timestamp.toISOString();
    watchdog.lastProgressAt = timestamp.toISOString();
    await matchStore.save(match);
    return { action: 'RECOVER', match, attempt: watchdog.recoveryAttempts };
  }
  return { action: 'NONE', match };
}

export { progressSignature };

export async function recordMonitorFailure(match, error, timestamp = new Date()) {
  const settings = (await configStore.get()).matchWatchdog ?? {};
  const previous = match.monitorFailure ?? {};
  const failure = {
    count: Number(previous.count ?? 0) + 1,
    firstAt: previous.firstAt ?? timestamp.toISOString(),
    lastAt: timestamp.toISOString(),
    message: String(error?.message ?? error).slice(0, 300),
    alertedAt: previous.alertedAt ?? null,
  };
  const alertAt = Number(settings.rconAlertFailures ?? 3);
  let action = 'NONE';
  if (failure.count >= alertAt && !failure.alertedAt) { action = 'ALERT'; failure.alertedAt = timestamp.toISOString(); }
  const elapsed = timestamp.getTime() - Date.parse(failure.firstAt);
  if (settings.cancelOnConnectionFailure !== false && elapsed >= Number(settings.cancelMinutes ?? 25) * 60_000) action = 'CANCEL';
  match.monitorFailure = failure;
  await matchStore.save(match);
  return { action, match, failure };
}

export async function clearMonitorFailure(match) {
  if (!match?.monitorFailure) return match;
  delete match.monitorFailure;
  await matchStore.save(match);
  return match;
}
