import { adminService } from '../matches/adminService.js';
import { buildCancelVote } from './cancelView.js';
import { cleanupMatchChannels } from '../services/matchCleanupService.js';
import { queueService } from '../matchmaking/queueService.js';
import { refreshQueueMessage } from '../services/queueMaintenanceService.js';

export async function handleCancelButton(interaction) {
  const [, choice, matchId] = interaction.customId.split(':');
  const result = await adminService.voteCancel({ matchId, userId: interaction.user.id, vote: choice === 'yes' });
  await interaction.update(buildCancelVote(result));
  if (result.cancelled) {
    await cleanupMatchChannels(interaction.client, result.match);
    await refreshQueueMessage(interaction.client, await queueService.get(result.match.queueId));
  }
}
