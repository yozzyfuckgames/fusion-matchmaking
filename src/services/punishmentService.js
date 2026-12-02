import { punishmentStore } from '../storage/punishmentStore.js';
import { configStore } from '../storage/configStore.js';

const DURATIONS_MINUTES = Object.freeze([10, 30, 120, 1440, 10080]);
const TEAM_KILL_DURATIONS_MINUTES = Object.freeze([30, 60, 1440, 10080]);
const ABANDONMENT_DURATIONS_MINUTES = Object.freeze([30, 60, 1440, 10080]);

export function createPunishmentService(repository = punishmentStore, now = () => new Date(), settings = configStore) {
  const activeUntil = (record) => record && Date.parse(record.expiresAt) > now().getTime();
  return Object.freeze({
    async get(discordId) {
      const record = await repository.get(discordId);
      return activeUntil(record) ? record : null;
    },
    async assertAllowed(discordId) {
      const record = await this.get(discordId);
      if (record) throw new Error(`Você está suspenso da fila até <t:${Math.floor(Date.parse(record.expiresAt) / 1000)}:F>. Motivo: ${record.reason}`);
    },
    async apply({ discordId, reason, adminId, minutes }) {
      const durations = settings?.get ? ((await settings.get()).punishments?.generalMinutes ?? DURATIONS_MINUTES) : DURATIONS_MINUTES;
      const previous = await repository.get(discordId);
      const count = (previous?.count ?? 0) + 1;
      const duration = minutes ?? durations[Math.min(count - 1, durations.length - 1)];
      const timestamp = now();
      const record = {
        discordId, count, reason, adminId, durationMinutes: duration,
        appliedAt: timestamp.toISOString(), expiresAt: new Date(timestamp.getTime() + duration * 60_000).toISOString(),
        history: [...(previous?.history ?? []), { reason, adminId, durationMinutes: duration, appliedAt: timestamp.toISOString() }],
      };
      await repository.save(record);
      return record;
    },
    async applyTeamKill({ discordId, teamKills, matchId }) {
      if (!Number.isInteger(teamKills) || teamKills < 1) return null;
      const durations = settings?.get ? ((await settings.get()).punishments?.teamKillMinutes ?? TEAM_KILL_DURATIONS_MINUTES) : TEAM_KILL_DURATIONS_MINUTES;
      const previous = await repository.get(discordId);
      if (previous?.history?.some((entry) => entry.matchId === matchId && entry.type === 'TEAM_KILL')) return previous;
      const priorIncidents = previous?.history?.filter((entry) => entry.type === 'TEAM_KILL').length ?? 0;
      const severity = Math.min(durations.length - 1, priorIncidents + teamKills - 1);
      const duration = durations[severity];
      const timestamp = now();
      const reason = `${teamKills} team kill(s) em ${matchId}`;
      const historyEntry = { type: 'TEAM_KILL', matchId, teamKills, reason, adminId: 'SYSTEM', durationMinutes: duration, appliedAt: timestamp.toISOString() };
      const record = {
        discordId, count: (previous?.count ?? 0) + 1, reason, adminId: 'SYSTEM', durationMinutes: duration,
        appliedAt: timestamp.toISOString(), expiresAt: new Date(timestamp.getTime() + duration * 60_000).toISOString(),
        history: [...(previous?.history ?? []), historyEntry],
      };
      await repository.save(record);
      return record;
    },
    async applyAbandonment({ discordId, matchId }) {
      const durations = settings?.get ? ((await settings.get()).punishments?.abandonmentMinutes ?? ABANDONMENT_DURATIONS_MINUTES) : ABANDONMENT_DURATIONS_MINUTES;
      const previous = await repository.get(discordId);
      if (previous?.history?.some((entry) => entry.matchId === matchId && entry.type === 'ABANDONMENT')) return previous;
      const priorIncidents = previous?.history?.filter((entry) => entry.type === 'ABANDONMENT').length ?? 0;
      const duration = durations[Math.min(priorIncidents, durations.length - 1)];
      const timestamp = now();
      const reason = `Abandono em ${matchId}`;
      const historyEntry = { type: 'ABANDONMENT', matchId, reason, adminId: 'SYSTEM', durationMinutes: duration, appliedAt: timestamp.toISOString() };
      const record = { discordId, count: (previous?.count ?? 0) + 1, reason, adminId: 'SYSTEM', durationMinutes: duration,
        appliedAt: timestamp.toISOString(), expiresAt: new Date(timestamp.getTime() + duration * 60_000).toISOString(), history: [...(previous?.history ?? []), historyEntry] };
      await repository.save(record);
      return record;
    },
    async remove(discordId, adminId) {
      const record = await repository.get(discordId);
      if (!record) return null;
      return repository.save({ ...record, expiresAt: now().toISOString(), removedBy: adminId, removedAt: now().toISOString() });
    },
  });
}

export const punishmentService = createPunishmentService();
