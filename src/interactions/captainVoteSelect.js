import { draftService } from '../matches/draftService.js';
import { buildCaptainVoteMessage } from './captainVoteView.js';
import { buildDraftMessage } from './draftView.js';

export async function handleCaptainVoteSelect(interaction) {
  await interaction.deferUpdate();
  const [, , matchId] = interaction.customId.split(':');
  let match = await draftService.voteCaptain({ matchId, voterId: interaction.user.id, candidateId: interaction.values[0] });
  if (Object.keys(match.captainVotes ?? {}).length === match.players.length) {
    match = await draftService.finishCaptainVote(matchId);
    await interaction.editReply(await buildDraftMessage(match));
    return;
  }
  await interaction.editReply(await buildCaptainVoteMessage(match));
}
