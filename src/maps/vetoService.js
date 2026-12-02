import { mapStore } from '../storage/mapStore.js';
import { matchStore } from '../storage/matchStore.js';
import { MatchError } from '../matches/matchService.js';
import { MatchState, transitionMatch } from '../matches/matchStateMachine.js';
import { mapsForFormat, nextVetoStep } from './vetoRules.js';
import { configStore } from '../storage/configStore.js';
import { stageDeadline } from '../matches/stageDeadlines.js';

export function createVetoService({ matches = matchStore, maps = mapStore, config = configStore, now = () => new Date() } = {}) {
  return Object.freeze({
    async initialize(matchId) {
      const match = await matches.get(matchId);
      if (!match || match.state !== MatchState.MAP_VETO) throw new MatchError('INVALID_STATE', 'A partida não está no veto.');
      const vetoConfig = (await config.get()).mapVeto ?? { banFirst: true, poolLimit: 0 };
      const serverType = match.serverType ?? 'NORMAL';
      const allEnabled = (await maps.getAll()).filter((map) => map.enabled && ((map.poolType ?? 'NORMAL') === serverType || map.poolType === 'BOTH'));
      const enabled = vetoConfig.poolLimit > 0 ? allEnabled.slice(0, vetoConfig.poolLimit) : allEnabled;
      const initialBans = vetoConfig.banFirst === false ? 0 : (match.format === 'MD1' ? 1 : 2);
      const needed = mapsForFormat[match.format] + initialBans;
      if (enabled.length < needed) throw new MatchError('MAP_POOL_SMALL', `O pool ${serverType} precisa de ao menos ${needed} mapas habilitados para ${match.format}, mas possui ${enabled.length}.`);
      match.vetoConfig = vetoConfig;
      match.mapPool = enabled.map(({ gameMapName, displayName, poolType }) => ({ gameMapName, displayName, poolType: poolType ?? 'NORMAL' }));
      match.veto = []; match.maps = []; match.updatedAt = now().toISOString();
      match.vetoDeadlineAt = stageDeadline(now());
      await matches.save(match); return match;
    },
    async act({ matchId, captainId, gameMapName, automatic = false }) {
      const match = await matches.get(matchId);
      if (!match || match.state !== MatchState.MAP_VETO) throw new MatchError('INVALID_STATE', 'O veto não está ativo.');
      const step = nextVetoStep(match);
      if (!step) throw new MatchError('VETO_FINISHED', 'O veto já terminou.');
      if (match.captains[step.captainIndex] !== captainId) throw new MatchError('NOT_YOUR_TURN', 'Não é a vez deste capitão.');
      const used = new Set(match.veto.map((entry) => entry.gameMapName));
      const map = match.mapPool.find((candidate) => candidate.gameMapName === gameMapName && !used.has(gameMapName));
      if (!map) throw new MatchError('MAP_UNAVAILABLE', 'Este mapa não está disponível no veto.');
      match.veto.push({ captainId, action: step.action, gameMapName, order: match.veto.length + 1, automatic, timestamp: now().toISOString() });
      if (step.action === 'PICK') match.maps.push({ ...map });
      match.updatedAt = now().toISOString();
      if (!nextVetoStep(match)) {
        if (match.vetoConfig?.banFirst !== false) {
          const usedAfterAction = new Set(match.veto.map((entry) => entry.gameMapName));
          const deciders = match.mapPool
            .filter((candidate) => !usedAfterAction.has(candidate.gameMapName))
            .slice(0, mapsForFormat[match.format] - match.maps.length)
            .map((candidate) => ({ ...candidate }));
          match.maps.push(...deciders);
        }
        if (match.maps.length !== mapsForFormat[match.format]) {
          throw new MatchError('VETO_INCOMPLETE', 'O veto terminou sem definir todos os mapas da série.');
        }
        const updated = transitionMatch(match, MatchState.SERVER_PREPARING, now().toISOString());
        delete updated.vetoDeadlineAt;
        await matches.save(updated); return updated;
      }
      match.vetoDeadlineAt = stageDeadline(now());
      await matches.save(match); return match;
    },
  });
}

export const vetoService = createVetoService();
