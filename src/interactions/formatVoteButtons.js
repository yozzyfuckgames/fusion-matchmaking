import { formatVoteCanFinish, matchService } from '../matches/matchService.js';
import { buildFormatVoteMessage } from './formatVoteView.js';
import { buildServerTypeVoteMessage } from './serverTypeVoteView.js';

export async function handleFormatVoteButton(interaction) {
  await interaction.deferUpdate();
  const [, format, matchId] = interaction.customId.split(':');
  let match = await matchService.voteFormat({ matchId, userId: interaction.user.id, format });
  if (formatVoteCanFinish(match)) {
    match = await matchService.finishFormatVote(matchId);
    await interaction.editReply(buildServerTypeVoteMessage(match));
    return;
  }
  await interaction.editReply(buildFormatVoteMessage(match));
}
