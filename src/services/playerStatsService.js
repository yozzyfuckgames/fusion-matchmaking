import { playerStore } from '../storage/playerStore.js';

export const STAT_KEYS = Object.freeze([
  'kills', 'deaths', 'damage', 'headshots', 'rounds', 'roundsPlayed', 'teamKills',
  'assists', 'utilityDamage', 'entryKills', 'entryDeaths', 'plants', 'defuses',
  'flashAssists', 'trades', 'clutches',
]);

export function mergeMatchStats(player, matchId, incoming) {
  player.stats ??= Object.fromEntries(STAT_KEYS.map((key) => [key, 0]));
  player.statsByMatch ??= {};
  const previous = player.statsByMatch[matchId] ?? {};
  const current = {};
  for (const key of STAT_KEYS) {
    current[key] = Math.max(0, Number(incoming?.[key] ?? 0));
    const delta = Math.max(0, current[key] - Number(previous[key] ?? 0));
    player.stats[key] = Number(player.stats[key] ?? 0) + delta;
  }
  player.statsByMatch[matchId] = current;
  return player;
}

export async function persistPlayerMatchStats(discordId, matchId, stats, repository = playerStore) {
  return repository.transact((records) => {
    const player = records[discordId];
    if (!player) return null;
    mergeMatchStats(player, matchId, stats);
    player.updatedAt = new Date().toISOString();
    return structuredClone(player);
  });
}

export function mergePlayerMapStats(player, match) {
  player.mapStats ??= {};
  player.mapStatsByMatch ??= {};
  player.mapStatsByMatch[match.id] ??= {};
  for (const map of match.mapStats ?? []) {
    if (player.mapStatsByMatch[match.id][map.mapIndex]) continue;
    const stats = map.players.find((entry) => entry.discordId === player.discordId);
    if (!stats) continue;
    const name = map.gameMapName;
    const aggregate = player.mapStats[name] ?? { matches: 0, wins: 0, losses: 0, ties: 0, kills: 0, deaths: 0, assists: 0, damage: 0, headshots: 0, roundsPlayed: 0 };
    const team = match.teams.team1.includes(player.discordId) ? 1 : 2;
    aggregate.matches += 1;
    if (!map.winner) aggregate.ties += 1;
    else if (map.winner === team) aggregate.wins += 1;
    else aggregate.losses += 1;
    for (const key of ['kills', 'deaths', 'assists', 'damage', 'headshots', 'roundsPlayed']) aggregate[key] += Number(stats[key] ?? 0);
    player.mapStats[name] = aggregate;
    player.mapStatsByMatch[match.id][map.mapIndex] = { gameMapName: name, ...stats };
  }
  return player;
}
