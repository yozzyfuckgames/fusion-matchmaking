import { matchStore } from '../storage/matchStore.js';
import { playerStore } from '../storage/playerStore.js';
import { mergeMatchStats, mergePlayerMapStats } from './playerStatsService.js';
import { INITIAL_PLACEMENT_MAX_ELO, isPlacementActive, PLACEMENT_MATCHES } from '../stats/placements.js';
import { configStore } from '../storage/configStore.js';

const ELO_K_FACTOR = 50;
const MINIMUM_ELO = 100;

function teamAverage(team, records) {
  return team.reduce((sum, discordId) => sum + records[discordId].mmr, 0) / team.length;
}

function expectedScore(ownRating, opponentRating) {
  return 1 / (1 + (10 ** ((opponentRating - ownRating) / 400)));
}

export function createMmrService({ players = playerStore, matches = matchStore, now = () => new Date(), config = configStore } = {}) {
  return Object.freeze({
    async applyResult(matchId) {
      const match = await matches.get(matchId);
      if (!match || match.state !== 'FINISHED') throw new Error('Somente partidas finalizadas podem alterar MMR.');
      const mmr = config?.get ? ((await config.get()).mmr ?? {}) : {};
      const minElo = mmr.minElo ?? MINIMUM_ELO;
      const timestamp = now().toISOString();
      const changes = await players.transact((records) => {
        const output = [];
        const statsByDiscordId = new Map((match.stats?.players ?? []).filter((entry) => entry.discordId).map((entry) => [entry.discordId, entry]));
        const team1Rating = teamAverage(match.teams.team1, records);
        const team2Rating = teamAverage(match.teams.team2, records);
        const expected = {
          1: expectedScore(team1Rating, team2Rating),
          2: expectedScore(team2Rating, team1Rating),
        };
        for (const discordId of match.players) {
          const player = records[discordId];
          if (!player) throw new Error(`Perfil ausente para ${discordId}.`);
          const previous = player.mmrHistory.find((entry) => entry.matchId === matchId);
          if (previous) { output.push(previous); continue; }
          const team = match.teams.team1.includes(discordId) ? 1 : 2;
          const result = match.tie ? 'TIE' : team === match.winner ? 'WIN' : 'LOSS';
          const actualScore = result === 'WIN' ? 1 : result === 'LOSS' ? 0 : 0.5;
          let ratingChange = Math.round(ELO_K_FACTOR * (actualScore - expected[team]));
          const placementActive = isPlacementActive(player);
          if (result === 'WIN') ratingChange = Math.max(1, ratingChange);
          if (result === 'LOSS') ratingChange = Math.min(-1, ratingChange);
          const ratingBefore = player.mmr;
          let ratingAfter = Math.max(minElo, ratingBefore + ratingChange);
          if (placementActive && player.placement.type === 'INITIAL') ratingAfter = Math.min(mmr.initialPlacementMaxElo ?? INITIAL_PLACEMENT_MAX_ELO, ratingAfter);
          const performanceStats = statsByDiscordId.get(discordId);
          const performanceScore = performanceStats ? Number(performanceStats.kills ?? 0) / Math.max(1, Number(performanceStats.deaths ?? 0)) : null;
          const entry = { ratingBefore, ratingChange: ratingAfter - ratingBefore, ratingAfter, matchId, result, performanceModifier: 0, performanceScore, scoreMultiplier: 1, placementMatch: placementActive ? (player.placement.played ?? 0) + 1 : null, timestamp };
          player.mmr = ratingAfter;
          player.matches += 1;
          if (result === 'WIN') player.wins += 1;
          if (result === 'LOSS') player.losses += 1;
          if (result === 'TIE') player.ties += 1;
          if (placementActive) {
            player.placement.played = (player.placement.played ?? 0) + 1;
            player.placement.required ??= PLACEMENT_MATCHES;
            if (player.placement.played >= player.placement.required) {
              player.placement.active = false;
              player.placement.revealedAt = timestamp;
              player.placement.finalMmr = ratingAfter;
            }
          }
          player.mmrHistory.push(entry);
          const matchStats = match.stats?.players?.find((stats) => stats.discordId === discordId
            || (stats.steamId64 && stats.steamId64 === player.steamId64)
            || stats.displayName?.toLocaleLowerCase('pt-BR') === player.displayName?.toLocaleLowerCase('pt-BR'));
          if (matchStats) mergeMatchStats(player, matchId, matchStats);
          mergePlayerMapStats(player, match);
          player.updatedAt = timestamp;
          output.push({ discordId, ...entry });
        }
        return output;
      });
      if (!match.mmrAppliedAt) {
        match.mmrAppliedAt = timestamp;
        await matches.save(match);
      }
      return changes;
    },

    async revertResult(matchId, { adminId, reason }) {
      const mmr = config?.get ? ((await config.get()).mmr ?? {}) : {};
      const match = await matches.get(matchId);
      if (!match?.mmrAppliedAt) throw new Error('Esta partida não possui MMR aplicado.');
      if (match.mmrRevertedAt) throw new Error('O resultado desta partida já foi revertido.');
      const timestamp = now().toISOString();
      await players.transact((records) => {
        for (const discordId of match.players) {
          const player = records[discordId];
          const index = player?.mmrHistory.findIndex((entry) => entry.matchId === matchId) ?? -1;
          if (index < 0) throw new Error(`Histórico de MMR ausente para ${discordId}.`);
          const [entry] = player.mmrHistory.splice(index, 1);
          player.mmr = Math.max(mmr.minElo ?? MINIMUM_ELO, player.mmr - entry.ratingChange);
          player.matches -= 1;
          if (entry.result === 'WIN') player.wins -= 1;
          if (entry.result === 'LOSS') player.losses -= 1;
          if (entry.result === 'TIE') player.ties -= 1;
          player.updatedAt = timestamp;
        }
      });
      match.mmrRevertedAt = timestamp;
      match.audit ??= [];
      match.audit.push({ type: 'RESULT_REVERTED', adminId, reason, previousState: 'MMR_APPLIED', newState: 'MMR_REVERTED', timestamp });
      await matches.save(match);
      return match;
    },
  });
}

export const mmrService = createMmrService();
