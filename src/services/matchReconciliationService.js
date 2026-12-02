import { matchStore } from '../storage/matchStore.js';
import { preparationService } from '../matches/preparationService.js';
import { seriesService } from '../matches/seriesService.js';
import { gameServerService } from './gameServerService.js';

const activeStates = new Set(['WAITING_PLAYERS', 'KNIFE', 'LIVE', 'MAP_FINISHED']);

export async function reconcileActiveMatches() {
  const result = { checked: 0, synchronized: 0, recovered: 0, failed: 0 };
  for (const matchId of await matchStore.listIds()) {
    let match = await matchStore.get(matchId);
    if (!match || !activeStates.has(match.state) || !match.server) continue;
    result.checked += 1;
    try {
      const target = match.server.serverId ? gameServerService.forServer(match.server.serverId) : gameServerService;
      const status = await target.getMatchStatus();
      if (status.matchId && status.matchId !== match.id) throw new Error(`Servidor reportou ${status.matchId}.`);
      if (match.state === 'LIVE' && status.state === 'IDLE') {
        match = await preparationService.recover(match.id); result.recovered += 1;
      } else if (match.state === 'WAITING_PLAYERS') {
        match = await preparationService.refreshReadiness(match.id); result.synchronized += 1;
      } else if (match.state === 'KNIFE') {
        match = await preparationService.refreshKnife(match.id); result.synchronized += 1;
      } else if (['LIVE', 'MAP_FINISHED'].includes(match.state)) {
        ({ match } = await seriesService.refresh(match.id)); result.synchronized += 1;
      }
      await matchStore.update(match.id, (current) => ({ ...current, lastReconciledAt: new Date().toISOString(), reconciliationError: null }));
    } catch (error) {
      result.failed += 1;
      await matchStore.update(match.id, (current) => ({ ...current, reconciliationError: { message: error.message, at: new Date().toISOString() } }));
    }
  }
  return result;
}
