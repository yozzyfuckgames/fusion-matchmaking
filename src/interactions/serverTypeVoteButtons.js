import { matchService } from '../matches/matchService.js';
import { draftService } from '../matches/draftService.js';
import { buildCaptainVoteMessage } from './captainVoteView.js';
import { buildDraftMessage } from './draftView.js';
import { buildServerTypeVoteMessage } from './serverTypeVoteView.js';
import { createTeamVoiceChannels } from '../services/teamVoiceService.js';
import { vetoService } from '../maps/vetoService.js';
import { publishVetoPanel } from '../services/vetoPanelService.js';

export async function advanceAfterServerTypeVote(interaction, match) {
  if (match.players.length > 2) {
    await interaction.editReply(await buildCaptainVoteMessage(match));
    return;
  }
  match = await draftService.selectCaptains(match.id);
  if (match.state === 'MAP_VETO') {
    await interaction.editReply(buildServerTypeVoteMessage(match));
    await createTeamVoiceChannels(interaction.guild, match);
    match = await vetoService.initialize(match.id);
    await publishVetoPanel(interaction.client, match);
    return;
  }
  await interaction.editReply(await buildDraftMessage(match));
}

export async function handleServerTypeVoteButton(interaction) {
  await interaction.deferUpdate();
  const [, serverType, matchId] = interaction.customId.split(':');
  let match = await matchService.voteServerType({ matchId, userId: interaction.user.id, serverType });
  if (matchService.serverTypeVoteCanFinish(match)) {
    match = await matchService.finishServerTypeVote(matchId);
    await advanceAfterServerTypeVote(interaction, match);
    return;
  }
  await interaction.editReply(buildServerTypeVoteMessage(match));
}
