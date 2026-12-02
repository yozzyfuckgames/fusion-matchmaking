import { SlashCommandBuilder } from 'discord.js';
import { rankingService } from '../stats/rankingService.js';
import { buildLeaderboard, buildProfile } from '../interactions/statsViews.js';
import { playerStore } from '../storage/playerStore.js';
import { PlayerError } from '../stats/playerService.js';

export const profileCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('profile').setDescription('Mostra um perfil competitivo.')
    .addUserOption((o) => o.setName('user').setDescription('Jogador; omita para ver seu perfil.')),
  async execute(interaction) {
    const user = interaction.options.getUser('user') ?? interaction.user;
    const profile = await rankingService.profile(user.id);
    if (!profile) throw new PlayerError('NOT_REGISTERED', 'Esse usuário ainda não registrou um nome competitivo.');
    await interaction.deferReply();
    await interaction.editReply(await buildProfile(profile, user));
  },
});

export const leaderboardCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('leaderboard').setDescription('Mostra o ranking por Elo.'),
  async execute(interaction) {
    await interaction.deferReply();
    await interaction.editReply(await buildLeaderboard(await rankingService.leaderboard(), interaction.client));
  },
});

export const mapStatsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('mapstats').setDescription('Mostra K/D/A, HS%, ADR e aproveitamento por mapa.')
    .addUserOption((o) => o.setName('jogador').setDescription('Jogador; vazio mostra suas estatísticas.')),
  async execute(interaction) {
    const user = interaction.options.getUser('jogador') ?? interaction.user;
    const profile = await playerStore.get(user.id);
    if (!profile) throw new PlayerError('NOT_REGISTERED', 'Esse usuário ainda não registrou um nome competitivo.');
    const rows = Object.entries(profile.mapStats ?? {}).map(([map, stats]) => {
      const winRate = stats.matches ? (stats.wins / stats.matches) * 100 : 0;
      const kd = stats.kills / Math.max(1, stats.deaths);
      const hs = stats.kills ? (stats.headshots / stats.kills) * 100 : 0;
      const adr = stats.damage / Math.max(1, stats.roundsPlayed);
      return { map, stats, winRate, kd, hs, adr };
    }).sort((a, b) => b.winRate - a.winRate || b.stats.matches - a.stats.matches);
    if (!rows.length) { await interaction.reply({ content: `${user} ainda não possui estatísticas por mapa.` }); return; }
    const line = (entry) => `**${entry.map}** · ${entry.stats.wins}V/${entry.stats.losses}D (${entry.winRate.toFixed(1)}%) · K/D/A ${entry.stats.kills}/${entry.stats.deaths}/${entry.stats.assists} · HS ${entry.hs.toFixed(1)}% · ADR ${entry.adr.toFixed(1)}`;
    const content = rows.slice(0, 12).map(line).join('\n');
    await interaction.reply({ content: `## Mapas de ${profile.displayName}\nMelhor: **${rows[0].map}** · Pior: **${rows.at(-1).map}**\n${content}` });
  },
});

export const historyCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('historico').setDescription('Mostra o histórico competitivo de um jogador.')
    .addUserOption((o) => o.setName('jogador').setDescription('Jogador; omita para ver o seu histórico.')),
  async execute(interaction) {
    const user = interaction.options.getUser('jogador') ?? interaction.user;
    const profile = await rankingService.profile(user.id);
    if (!profile) throw new PlayerError('NOT_REGISTERED', 'Esse usuário ainda não registrou um nome competitivo.');
    if (profile.placementProgress?.active) {
      await interaction.reply({ content: `${profile.displayName} está em colocação: **${profile.placementProgress.played} de ${profile.placementProgress.required} partidas**. O ELO e o Level permanecem ocultos.`, ephemeral: true });
      return;
    }
    const entries = profile.mmrHistory.slice(-15).reverse();
    const content = entries.map((entry) => `**${entry.matchId}** · ${entry.result} · ${entry.ratingChange >= 0 ? '+' : ''}${entry.ratingChange} · ${entry.ratingAfter} Elo`).join('\n') || 'Nenhuma partida registrada.';
    await interaction.reply({ content: `## Histórico de ${profile.displayName}\n${content}`, ephemeral: true });
  },
});
