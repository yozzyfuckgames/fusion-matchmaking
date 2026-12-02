import { matchStore } from '../storage/matchStore.js';
import { playerStore } from '../storage/playerStore.js';
import { playerNameKey } from '../utils/playerName.js';
import { persistPlayerMatchStats } from './playerStatsService.js';
import { punishmentService } from './punishmentService.js';

async function participantProfiles(match) {
  const ids = [...new Set([...match.players, ...(match.substitutions ?? []).flatMap((entry) => [entry.oldPlayerId, entry.newPlayerId])])];
  return Promise.all(ids.map(async (discordId) => [discordId, await playerStore.get(discordId)]));
}

export async function captureMatchStats(matchId, stats, onlyDisplayName = null) {
  const match = await matchStore.get(matchId);
  if (!match) return null;
  const profiles = await participantProfiles(match);
  const byName = new Map(profiles.filter(([, profile]) => profile?.displayName).map(([id, profile]) => [playerNameKey(profile.displayName), id]));
  const bySteam = new Map(profiles.filter(([, profile]) => profile?.steamId64).map(([id, profile]) => [profile.steamId64, id]));
  const wanted = onlyDisplayName ? playerNameKey(onlyDisplayName) : null;
  const captures = [];
  for (const entry of stats?.players ?? []) {
    if (wanted && playerNameKey(entry.displayName) !== wanted) continue;
    const discordId = (entry.steamId64 && bySteam.get(entry.steamId64)) || byName.get(playerNameKey(entry.displayName));
    if (!discordId) continue;
    const snapshot = { ...entry, discordId, capturedAt: new Date().toISOString() };
    captures.push(snapshot);
    await persistPlayerMatchStats(discordId, matchId, snapshot);
  }
  await matchStore.update(matchId, (current) => {
    current.statsSnapshots ??= {};
    for (const entry of captures) current.statsSnapshots[entry.discordId] = entry;
    current.updatedAt = new Date().toISOString();
    return current;
  });
  return applyTeamKillPenalties(matchId);
}

export async function applyTeamKillPenalties(matchId) {
  let match = await matchStore.get(matchId);
  if (!match) return null;
  match.teamKillPunishments ??= {};
  for (const entry of match.stats?.players ?? Object.values(match.statsSnapshots ?? {})) {
    if (!entry.discordId || !Number.isInteger(entry.teamKills) || entry.teamKills < 1 || match.teamKillPunishments[entry.discordId]) continue;
    const punishment = await punishmentService.applyTeamKill({ discordId: entry.discordId, teamKills: entry.teamKills, matchId });
    match.teamKillPunishments[entry.discordId] = { teamKills: entry.teamKills, durationMinutes: punishment.durationMinutes, appliedAt: punishment.appliedAt };
  }
  await matchStore.save(match);
  return match;
}
