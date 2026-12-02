import { draftService } from '../matches/draftService.js';
import { createTeamVoiceChannels } from '../services/teamVoiceService.js';
import { buildDraftMessage } from './draftView.js';
import { vetoService } from '../maps/vetoService.js';
import { createMatchRoom } from '../services/matchDiscordService.js';
import { publishVetoPanel } from '../services/vetoPanelService.js';

export async function handleDraftSelect(interaction) {
  await interaction.deferUpdate();
  const [, , matchId] = interaction.customId.split(':');
  const match = await draftService.pick({ matchId, captainId: interaction.user.id, playerId: interaction.values[0] });
  if (match.state === 'MAP_VETO') {
    await interaction.editReply(await buildDraftMessage(match));
    await createTeamVoiceChannels(interaction.guild, match);
    await createMatchRoom(interaction.guild, match);
    const veto = await vetoService.initialize(match.id);
    await publishVetoPanel(interaction.client, veto);
    return;
  }
  await interaction.editReply(await buildDraftMessage(match));
}
