import { MessageFlags } from 'discord.js';
import { commands } from '../services/commandRegistry.js';
import { QueueError } from '../matchmaking/queueService.js';
import { PlayerError } from '../stats/playerService.js';
import { PartyError } from '../parties/partyService.js';
import { MatchError } from '../matches/matchService.js';
import { MatchStateError } from '../matches/matchStateMachine.js';
import { handlePartyQueueSelect, handleQueueButton, handleQueueJoinChoice } from '../interactions/queueButtons.js';
import { handlePartyButton } from '../interactions/partyButtons.js';
import { handleFormatVoteButton } from '../interactions/formatVoteButtons.js';
import { handleDraftSelect } from '../interactions/draftSelect.js';
import { handleVetoSelect } from '../interactions/vetoSelect.js';
import { MapError } from '../maps/mapService.js';
import { handleLeaderboardButton } from '../interactions/leaderboardButtons.js';
import { handleCancelButton } from '../interactions/cancelButtons.js';
import { handleMixConfigSelect } from '../commands/community.js';
import { handlePredictionButton } from '../interactions/predictionButtons.js';
import { handleCaptainVoteSelect } from '../interactions/captainVoteSelect.js';
import { handleServerTypeVoteButton } from '../interactions/serverTypeVoteButtons.js';
import { handleConnectButton } from '../interactions/connectButtons.js';

async function sendError(interaction, message) {
  const payload = { content: message, flags: MessageFlags.Ephemeral };
  try {
    if (interaction.replied || interaction.deferred) await interaction.followUp(payload);
    else await interaction.reply(payload);
  } catch (responseError) {
    if (![10062, 40060].includes(responseError?.code)) console.error('[Mix Discord] Falha ao responder interação com erro:', responseError);
  }
}

export async function handleInteraction(interaction) {
  try {
    if (interaction.isAutocomplete()) {
      const command = commands.get(interaction.commandName);
      if (command?.autocomplete) await command.autocomplete(interaction);
      else await interaction.respond([]);
      return;
    }
    if (interaction.isChatInputCommand()) {
      const command = commands.get(interaction.commandName);
      if (command) {
        await command.execute(interaction);
      }
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith('queue:')) {
      await handleQueueButton(interaction);
      return;
    }
    if (interaction.isButton() && interaction.customId.startsWith('queuejoin:')) {
      await handleQueueJoinChoice(interaction);
      return;
    }
    if (interaction.isButton() && interaction.customId.startsWith('party:')) {
      await handlePartyButton(interaction);
      return;
    }
    if (interaction.isButton() && interaction.customId.startsWith('format:')) {
      await handleFormatVoteButton(interaction);
      return;
    }
    if (interaction.isButton() && interaction.customId.startsWith('servertype:')) {
      await handleServerTypeVoteButton(interaction);
      return;
    }
    if (interaction.isButton() && interaction.customId.startsWith('leaderboard:')) {
      await handleLeaderboardButton(interaction);
      return;
    }
    if (interaction.isButton() && interaction.customId.startsWith('cancel:')) {
      await handleCancelButton(interaction);
      return;
    }
    if (interaction.isButton() && interaction.customId.startsWith('prediction:')) {
      await handlePredictionButton(interaction);
      return;
    }
    if (interaction.isButton() && interaction.customId.startsWith('matchconnect:')) {
      await handleConnectButton(interaction);
      return;
    }
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('draft:')) {
      await handleDraftSelect(interaction);
      return;
    }
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('captain:')) {
      await handleCaptainVoteSelect(interaction);
      return;
    }
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('veto:')) {
      await handleVetoSelect(interaction);
      return;
    }
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('queueparty:')) {
      await handlePartyQueueSelect(interaction);
      return;
    }
    if (interaction.isChannelSelectMenu() && interaction.customId.startsWith('mixconfig:')) {
      await handleMixConfigSelect(interaction);
    }
  } catch (error) {
    if (!(error instanceof QueueError) && !(error instanceof PlayerError) && !(error instanceof PartyError)
      && !(error instanceof MatchError) && !(error instanceof MatchStateError) && !(error instanceof MapError)) {
      console.error('[Mix Discord] Erro em interação:', error);
    }
    if (interaction.isAutocomplete()) {
      if (!interaction.responded) await interaction.respond([]).catch(() => undefined);
    } else await sendError(interaction, error.message || 'Não foi possível concluir a interação.');
  }
}
