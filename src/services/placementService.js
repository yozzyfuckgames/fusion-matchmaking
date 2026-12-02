import { configStore } from '../storage/configStore.js';
import { playerStore } from '../storage/playerStore.js';
import { PLACEMENT_MATCHES } from '../stats/placements.js';

export async function initializeMissingPlacements() {
  const config = await configStore.get();
  const season = config.activeSeason ?? { id: 'SEASON-1' };
  const required = config.seasonSettings?.placementMatches ?? PLACEMENT_MATCHES;
  const timestamp = new Date().toISOString();
  return playerStore.transact((players) => {
    let initialized = 0;
    for (const player of Object.values(players)) {
      if (player.placement) continue;
      player.placement = {
        active: true, type: 'INITIAL', played: 0, required,
        baselineMmr: player.mmr ?? 1000, seasonId: season.id, startedAt: timestamp,
      };
      initialized += 1;
    }
    return initialized;
  });
}
