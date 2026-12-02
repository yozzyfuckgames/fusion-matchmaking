import { rankingService } from '../stats/rankingService.js';
import { buildLeaderboard } from './statsViews.js';

export async function handleLeaderboardButton(interaction) {
  await interaction.deferUpdate();
  const [, action, rawPage] = interaction.customId.split(':');
  let page = Number.parseInt(rawPage, 10);
  if (action === 'first') page = 0;
  if (action === 'last') {
    const overview = await rankingService.leaderboard(0);
    page = overview.pageCount - 1;
  }
  if (!Number.isInteger(page)) page = 0;
  await interaction.editReply(await buildLeaderboard(await rankingService.leaderboard(page), interaction.client));
}
