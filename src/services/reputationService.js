import { matchStore } from '../storage/matchStore.js';
import { playerStore } from '../storage/playerStore.js';

export function createReputationService({ matches = matchStore, players = playerStore, now = () => new Date() } = {}) {
  return Object.freeze({
    async rate({ matchId, authorId, targetId, score, comment }) {
      const match = await matches.get(matchId);
      if (!match || match.state !== 'FINISHED') throw new Error('A avaliação exige uma partida finalizada.');
      if (!match.players.includes(authorId) || !match.players.includes(targetId)) throw new Error('Os dois jogadores precisam ter participado dessa partida.');
      if (authorId === targetId) throw new Error('Você não pode avaliar a si mesmo.');
      if (!Number.isInteger(score) || score < 1 || score > 5) throw new Error('A nota deve estar entre 1 e 5.');
      const timestamp = now().toISOString();
      return players.transact((records) => {
        const target = records[targetId];
        if (!target) throw new Error('O perfil do jogador avaliado não foi encontrado.');
        target.reputation ??= { total: 0, count: 0, average: 0, history: [] };
        if (target.reputation.history.some((entry) => entry.matchId === matchId && entry.authorId === authorId)) {
          throw new Error('Você já avaliou esse jogador nessa partida.');
        }
        const entry = { matchId, authorId, score, comment: comment?.trim() || null, createdAt: timestamp };
        target.reputation.total += score;
        target.reputation.count += 1;
        target.reputation.average = Number((target.reputation.total / target.reputation.count).toFixed(2));
        target.reputation.history.push(entry);
        target.updatedAt = timestamp;
        return { ...entry, average: target.reputation.average, count: target.reputation.count };
      });
    },
  });
}

export const reputationService = createReputationService();
