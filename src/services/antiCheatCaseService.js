import { antiCheatEvidenceStore } from '../storage/antiCheatEvidenceStore.js';

const detectorWeights = Object.freeze({
  invalid_convar: 50, invalid_angles: 45, aimbot: 40, aimlock: 40,
  triggerbot: 35, bhop: 30, anti_duck_delay: 30, no_lerp: 30,
  macro: 25, auto_shoot: 25, silent_strafe: 22, perfect_strafe: 20,
  ahk_strafe: 20, instant_defuse: 35, chat_clear: 15, newline_name: 15,
  noisemaker_spam: 10, high_ping: 0,
});

function eventId(serverId, event) { return `${serverId}:${event.sequence}:${event.timestamp}`; }
function playerKey(event) { return event.steamId64 && event.steamId64 !== 'UNKNOWN' ? `steam64:${event.steamId64}` : `steam2:${event.steamId}`; }
function confidenceLevel(score) {
  if (score >= 90) return 'CRITICAL';
  if (score >= 65) return 'HIGH';
  if (score >= 35) return 'MEDIUM';
  return 'LOW';
}

function scoreCase(record, events, priorCases, settings) {
  if (events.some((event) => event.eventType === 'BAN' && event.banApplied)) return 100;
  const windowSeconds = Math.max(5, Number(settings.confidenceWindowMinutes) || 30) * 60;
  const latest = Math.max(...events.map((event) => Number(event.timestamp) || 0), 0);
  const recent = events.filter((event) => latest - Number(event.timestamp) <= windowSeconds && event.eventType !== 'BAN');
  const base = recent.reduce((sum, event) => sum + (detectorWeights[event.detector] ?? 15), 0);
  const distinctBonus = Math.max(0, new Set(recent.map((event) => event.detector)).size - 1) * 5;
  const recurrenceBonus = Math.min(20, priorCases.filter((item) => item.playerKey === record.playerKey).length * 5);
  return Math.min(100, base + distinctBonus + recurrenceBonus);
}

function normalizeState(state) {
  state.cursors ??= {}; state.events ??= {}; state.cases ??= {}; state.health ??= {};
  state.nextCaseNumber = Math.max(1, Number(state.nextCaseNumber) || 1);
  return state;
}

export async function registerAntiCheatEvent(server, event, settings) {
  let result;
  await antiCheatEvidenceStore.update((state) => {
    normalizeState(state);
    const id = eventId(server.id, event);
    if (state.events[id]) {
      const existing = state.events[id];
      const existingCase = state.cases[existing.caseId];
      result = { event: structuredClone(existing), caseRecord: structuredClone(existingCase), shouldNotify: existing.notified === true && !existing.webhookDeliveredAt, suppressedBefore: existing.suppressedBefore ?? 0 };
      return state;
    }
    const key = playerKey(event);
    const occurredAt = new Date(event.timestamp * 1000).toISOString();
    const caseWindowMs = Math.max(30, Number(settings.caseWindowMinutes) || 1440) * 60_000;
    let record = Object.values(state.cases).find((item) => item.status === 'OPEN' && item.playerKey === key
      && Date.parse(occurredAt) - Date.parse(item.updatedAt) <= caseWindowMs);
    const created = !record;
    if (!record) {
      const caseId = `FAC-${String(state.nextCaseNumber++).padStart(6, '0')}`;
      record = { id: caseId, playerKey: key, steamId: event.steamId, steamId64: event.steamId64, playerName: event.playerName,
        status: 'OPEN', createdAt: occurredAt, updatedAt: occurredAt, eventIds: [], detectors: {}, serverIds: [], demoRefs: [],
        confidence: 0, confidenceLevel: 'LOW', recurrence: 0, suppressedEvents: 0, notificationState: {}, reviews: [] };
      state.cases[caseId] = record;
    }
    record.updatedAt = occurredAt; record.playerName = event.playerName;
    if (!record.eventIds.includes(id)) record.eventIds.push(id);
    if (!record.serverIds.includes(server.id)) record.serverIds.push(server.id);
    record.detectors[event.detector] = (record.detectors[event.detector] ?? 0) + 1;
    if (event.demoFile) {
      const demoRef = `${event.matchId ?? 'SEM_PARTIDA'}:${event.demoFile}:${event.tickStart}-${event.tickEnd}`;
      if (!record.demoRefs.includes(demoRef)) record.demoRefs.push(demoRef);
    }
    const priorCases = Object.values(state.cases).filter((item) => item.id !== record.id);
    record.recurrence = priorCases.filter((item) => item.playerKey === key).length;
    const caseEvents = record.eventIds.map((eventKey) => state.events[eventKey]).filter(Boolean).concat([{ id, serverId: server.id, ...event }]);
    record.confidence = scoreCase(record, caseEvents, priorCases, settings);
    record.confidenceLevel = confidenceLevel(record.confidence);

    const cooldownMs = Math.max(10, Number(settings.spamCooldownSeconds) || 120) * 1000;
    const notification = record.notificationState[event.detector] ?? { lastAt: null, suppressed: 0 };
    const lastAt = notification.lastAt ? Date.parse(notification.lastAt) : 0;
    const shouldNotify = created || event.eventType === 'BAN' || Date.parse(occurredAt) - lastAt >= cooldownMs;
    const suppressedBefore = notification.suppressed;
    if (shouldNotify) { notification.lastAt = occurredAt; notification.suppressed = 0; }
    else { notification.suppressed += 1; record.suppressedEvents += 1; }
    record.notificationState[event.detector] = notification;

    state.events[id] = { id, caseId: record.id, serverId: server.id, ...event, confidence: record.confidence,
      confidenceLevel: record.confidenceLevel, ingestedAt: new Date().toISOString(), webhookDeliveredAt: null,
      notified: shouldNotify, suppressedBefore, screenshots: [] };
    const ordered = Object.values(state.events).sort((a, b) => String(b.ingestedAt ?? b.deliveredAt).localeCompare(String(a.ingestedAt ?? a.deliveredAt)));
    const limit = Math.max(50, Math.min(5000, Number(settings.retainEvidence) || 500));
    state.events = Object.fromEntries(ordered.slice(0, limit).map((item) => [item.id, item]));
    result = { event: state.events[id], caseRecord: structuredClone(record), shouldNotify, suppressedBefore };
    return state;
  });
  return result;
}

export async function completeAntiCheatEvent(serverId, event, webhookDelivered) {
  const id = eventId(serverId, event);
  await antiCheatEvidenceStore.update((state) => {
    normalizeState(state);
    state.cursors[serverId] = Math.max(Number(state.cursors[serverId] ?? 0), event.sequence);
    if (state.events[id]) {
      state.events[id].processedAt = new Date().toISOString();
      if (webhookDelivered) state.events[id].webhookDeliveredAt = state.events[id].processedAt;
    }
    return state;
  });
}

export async function getAntiCheatCase(caseId) {
  const state = normalizeState(await antiCheatEvidenceStore.read());
  const record = state.cases[String(caseId).toUpperCase()];
  if (!record) throw new Error('Caso anticheat não encontrado.');
  return { ...record, events: record.eventIds.map((id) => state.events[id]).filter(Boolean) };
}

export async function reviewAntiCheatCase({ caseId, decision, adminId, note }) {
  const allowed = new Set(['CONFIRMED', 'FALSE_POSITIVE', 'INCONCLUSIVE', 'PUNISHED', 'OPEN']);
  if (!allowed.has(decision)) throw new Error('Decisão de revisão inválida.');
  let reviewed;
  await antiCheatEvidenceStore.update((state) => {
    normalizeState(state);
    const record = state.cases[String(caseId).toUpperCase()];
    if (!record) throw new Error('Caso anticheat não encontrado.');
    const review = { decision, adminId, note: note || null, createdAt: new Date().toISOString() };
    record.status = decision; record.updatedAt = review.createdAt; record.reviews.push(review);
    reviewed = structuredClone(record);
    return state;
  });
  return reviewed;
}

export async function antiCheatMetrics() {
  const state = normalizeState(await antiCheatEvidenceStore.read());
  const events = Object.values(state.events); const cases = Object.values(state.cases);
  const byDetector = {};
  for (const event of events) byDetector[event.detector] = (byDetector[event.detector] ?? 0) + 1;
  const confirmedCases = cases.filter((record) => ['CONFIRMED', 'PUNISHED'].includes(record.status)).length;
  const falsePositiveCases = cases.filter((record) => record.status === 'FALSE_POSITIVE').length;
  const conclusiveReviews = confirmedCases + falsePositiveCases;
  return {
    totalEvents: events.length,
    accusations: events.filter((event) => event.eventType !== 'BAN').length,
    bans: events.filter((event) => event.eventType === 'BAN').length,
    confirmedBans: events.filter((event) => event.eventType === 'BAN' && event.banApplied).length,
    suppressed: events.filter((event) => event.notified === false).length,
    cases: cases.length,
    openCases: cases.filter((record) => record.status === 'OPEN').length,
    falsePositiveCases,
    precisionPercent: conclusiveReviews ? Math.round((confirmedCases / conclusiveReviews) * 1000) / 10 : null,
    reviewed: Object.fromEntries(['CONFIRMED', 'FALSE_POSITIVE', 'INCONCLUSIVE', 'PUNISHED'].map((status) => [status, cases.filter((record) => record.status === status).length])),
    byDetector,
  };
}

export async function recordAntiCheatHealth(server, observation, settings) {
  let alert = null;
  await antiCheatEvidenceStore.update((state) => {
    normalizeState(state);
    const now = new Date().toISOString();
    const previous = state.health[server.id] ?? { failures: 0, downAlerted: false, disabledAlerted: false, signature: null };
    const current = { ...previous, serverId: server.id, serverName: server.name, checkedAt: now };
    if (!observation.ok) {
      current.failures = Number(previous.failures || 0) + 1;
      current.lastError = observation.error || 'Plugin não respondeu ao comando de consulta.';
      const threshold = Math.max(1, Number(settings.watchdogFailureThreshold) || 3);
      if (current.failures >= threshold && !previous.downAlerted) {
        current.downAlerted = true;
        alert = { type: 'DOWN', message: current.lastError, failures: current.failures };
      }
    } else {
      if (previous.downAlerted) alert = { type: 'RECOVERED', message: 'O anticheat voltou a responder.' };
      current.failures = 0; current.downAlerted = false; current.lastSuccessAt = now; current.lastError = null;
      const signature = JSON.stringify(observation.health ?? {});
      if (previous.signature && signature !== previous.signature) alert = { type: 'CONFIG_CHANGED', message: 'Versão, ação ou módulos ativos foram alterados.', health: observation.health };
      current.signature = signature; current.health = observation.health;
      const disabled = observation.health?.enabled === false;
      if (disabled && !previous.disabledAlerted) alert = { type: 'DISABLED', message: 'O módulo complementar do FusionAC está desativado.', health: observation.health };
      if (!disabled && previous.disabledAlerted && !alert) alert = { type: 'RECOVERED', message: 'O módulo complementar do FusionAC foi reativado.', health: observation.health };
      current.disabledAlerted = disabled;
    }
    state.health[server.id] = current;
    return state;
  });
  return alert;
}

export { detectorWeights, confidenceLevel };
