import { configStore } from '../storage/configStore.js';
import { playerStore } from '../storage/playerStore.js';
import { faceitLevelForElo, faceitLevelRanges } from '../stats/faceitLevels.js';
import { PLACEMENT_MATCHES } from '../stats/placements.js';

export function seasonalBaseline(player, settings = {}) {
  const previousLevel = faceitLevelForElo(player.mmr);
  const recent = (player.mmrHistory ?? []).slice(-50);
  const recentWins = recent.filter((entry) => entry.result === 'WIN').length;
  const active = (player.wins ?? 0) >= 20;
  const goodForm = recent.length > 0 && recentWins / recent.length >= 0.5;
  if (previousLevel === 10) {
    const compressed = active ? 2001 + Math.round((player.mmr - 2001) * (settings.topCompressionPercent ?? 60) / 100) : 2000;
    return { mmr: Math.max(1851, compressed), previousLevel, targetLevel: active ? 10 : 9, active, goodForm };
  }
  const targetLevel = active || goodForm ? previousLevel : Math.max(1, previousLevel - 1);
  const range = faceitLevelRanges[targetLevel - 1];
  const mmr = targetLevel === previousLevel ? player.mmr : Math.min(player.mmr, Number.isFinite(range.max) ? range.max : player.mmr);
  return { mmr, previousLevel, targetLevel, active, goodForm };
}

export const seasonService = Object.freeze({
  async current() { return (await configStore.get()).activeSeason ?? { id: 'SEASON-1', name: 'Temporada 1' }; },
  async start(name) {
    const config = await configStore.get();
    const seasonSettings = config.seasonSettings ?? {};
    const previous = config.activeSeason ?? { id: 'SEASON-1', name: 'Temporada 1' };
    const number = Number.parseInt(previous.id.match(/\d+$/)?.[0] ?? '1', 10) + 1;
    const timestamp = new Date().toISOString();
    await playerStore.transact((players) => {
      for (const player of Object.values(players)) {
        const baseline = seasonalBaseline(player, seasonSettings);
        player.seasons ??= {};
        player.seasons[previous.id] = { mmr: player.mmr, wins: player.wins, losses: player.losses, ties: player.ties, matches: player.matches, placement: player.placement, endedAt: timestamp };
        Object.assign(player, {
          mmr: baseline.mmr, wins: 0, losses: 0, ties: 0, matches: 0, mmrHistory: [],
          placement: {
            active: true, type: 'SEASONAL', played: 0, required: seasonSettings.placementMatches ?? PLACEMENT_MATCHES,
            baselineMmr: baseline.mmr, previousMmr: player.seasons[previous.id].mmr,
            previousLevel: baseline.previousLevel, targetLevel: baseline.targetLevel,
            activityQualified: baseline.active, goodRecentForm: baseline.goodForm,
            seasonId: `SEASON-${number}`, startedAt: timestamp,
          },
        });
      }
      return players;
    });
    const activeSeason = { id: `SEASON-${number}`, name, startedAt: timestamp };
    await configStore.update((current) => ({ ...current, activeSeason }));
    return activeSeason;
  },
});
