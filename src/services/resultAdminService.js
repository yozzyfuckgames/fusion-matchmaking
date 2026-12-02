import { matchStore } from '../storage/matchStore.js';
import { mmrService } from './mmrService.js';

function assertFinished(match) {
  if (!match || match.state !== 'FINISHED') throw new Error('A partida não está finalizada.');
}

export const resultAdminService = Object.freeze({
  async setMvp(matchId, type, playerId, team) {
    const match = await matchStore.get(matchId); assertFinished(match);
    if (!match.players.includes(playerId)) throw new Error('O MVP precisa pertencer à partida.');
    match.mvp ??= {};
    if (type === 'match') match.mvp.match = playerId;
    else {
      const key = team === 1 ? 'team1' : 'team2';
      if (!match.teams[key].includes(playerId)) throw new Error(`O jogador não pertence ao Time ${team}.`);
      match.mvp[key] = playerId;
    }
    match.audit ??= []; match.audit.push({ type: 'MVP_SET', mvpType: type, team, playerId, timestamp: new Date().toISOString() });
    await matchStore.save(match); return match;
  },
  async setWinner(matchId, winner, adminId) {
    let match = await matchStore.get(matchId); assertFinished(match);
    if (![1, 2].includes(winner)) throw new Error('Time vencedor inválido.');
    if (match.winner === winner && !match.mmrRevertedAt) return match;
    if (match.mmrAppliedAt && !match.mmrRevertedAt) await mmrService.revertResult(matchId, { adminId, reason: 'Correção administrativa do vencedor' });
    match = await matchStore.get(matchId);
    match.winner = winner; match.loser = winner === 1 ? 2 : 1; match.tie = false;
    match.mmrAppliedAt = null; match.mmrRevertedAt = null;
    match.audit ??= []; match.audit.push({ type: 'WINNER_CORRECTED', winner, adminId, timestamp: new Date().toISOString() });
    await matchStore.save(match); await mmrService.applyResult(matchId);
    return matchStore.get(matchId);
  },
});
