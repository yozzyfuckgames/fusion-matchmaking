import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { mixEmbed, MIX_COLORS } from '../ui/theme.js';
import { renderLeaderboardCard, renderProfileCard } from '../services/statsCardService.js';

export async function buildProfile(profile, user) {
  const filename = `mix-profile-${profile.discordId}.png`;
  const card = new AttachmentBuilder(await renderProfileCard(profile, user), { name: filename });
  return {
    embeds: [mixEmbed({ color: MIX_COLORS.danger, title: `Estatísticas de ${profile.displayName}` }).setImage(`attachment://${filename}`)],
    files: [card],
  };
}

export async function buildLeaderboard(board, client) {
  const userPairs = await Promise.all(board.players.map(async (player) => {
    try { return [player.discordId, await client.users.fetch(player.discordId)]; } catch { return [player.discordId, null]; }
  }));
  const filename = `mix-leaderboard-${board.page}.png`;
  const card = new AttachmentBuilder(await renderLeaderboardCard(board, new Map(userPairs)), { name: filename });
  return {
    embeds: [mixEmbed({ color: MIX_COLORS.danger, title: 'MIX ELO Classificação' }).setImage(`attachment://${filename}`)],
    files: [card],
    attachments: [],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('leaderboard:first').setLabel('Primeira').setStyle(ButtonStyle.Secondary).setDisabled(board.page === 0),
      new ButtonBuilder().setCustomId(`leaderboard:page:${board.page - 1}`).setLabel('Anterior').setStyle(ButtonStyle.Secondary).setDisabled(board.page === 0),
      new ButtonBuilder().setCustomId(`leaderboard:refresh:${board.page}`).setLabel('Atualizar').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`leaderboard:page:${board.page + 1}`).setLabel('Próxima').setStyle(ButtonStyle.Secondary).setDisabled(board.page + 1 >= board.pageCount),
      new ButtonBuilder().setCustomId('leaderboard:last').setLabel('Última').setStyle(ButtonStyle.Secondary).setDisabled(board.page + 1 >= board.pageCount),
    )],
  };
}
