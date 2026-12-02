import { buildQueueMessage } from './queueView.js';
import { QueueError, queueService } from '../matchmaking/queueService.js';
import { matchService } from '../matches/matchService.js';
import { partyService } from '../parties/partyService.js';
import { playerService } from '../stats/playerService.js';
import { buildPartyQueueChoice } from './partyQueueView.js';
import { punishmentService } from '../services/punishmentService.js';
import { configStore } from '../storage/configStore.js';
import { matchStore } from '../storage/matchStore.js';
import { republishQueueMessage } from '../services/queueMessageService.js';
import { createMatchRoom, publishFormatVotePanel } from '../services/matchDiscordService.js';
import { cancelMatchIfRoomMissing } from '../services/matchCleanupService.js';
import { notifyQueueThreshold } from '../services/queueAlertService.js';

async function ensureQueueAllowed(userIds) {
  const config = await configStore.get();
  if (config.maintenance?.enabled) throw new Error(`O MIX está em manutenção: ${config.maintenance.reason}`);
  await Promise.all(userIds.map((id) => punishmentService.assertAllowed(id)));
}

async function ensureNotInActiveMatch(client, userIds) {
  const wanted = new Set(userIds);
  for (const matchId of await matchStore.listIds()) {
    const match = await matchStore.get(matchId);
    if (!match || ['FINISHED', 'CANCELLED'].includes(match.state)) continue;
    if (match.players.some((id) => wanted.has(id))) {
      if (await cancelMatchIfRoomMissing(client, match)) continue;
      const room = match.matchRoomChannelId ? ` na sala <#${match.matchRoomChannelId}>` : '';
      throw new QueueError(
        'ACTIVE_MATCH',
        `Você ou um membro da sua party já participa da partida **${match.id}**${room}. Termine a partida ou peça a um administrador para usar \`/canceladm\` nela.`,
      );
    }
  }
}

async function openNextQueue(client, queueId) {
  const next = await queueService.openNextMatch(queueId);
  await republishQueueMessage(client, next);
}

async function createRoomOrRollback(client, guild, match) {
  try {
    return await createMatchRoom(guild, match);
  } catch (error) {
    const cancelled = await cancelMatchIfRoomMissing(client, match);
    if (cancelled) {
      const reopened = await queueService.get(match.queueId);
      if (reopened) await republishQueueMessage(client, reopened).catch(() => undefined);
      throw new QueueError('MATCH_ROOM_FAILED', `Não foi possível criar a sala da partida; a reserva foi desfeita e a fila foi reaberta. Detalhe: ${error.message}`);
    }
    throw error;
  }
}

async function publishQueue(interaction, queue) {
  const channel = await interaction.client.channels.fetch(queue.channelId);
  const message = await channel.messages.fetch(queue.messageId);
  if (queue.status === 'READY') {
    const match = await matchService.createFromQueue(queue.id);
    await createRoomOrRollback(interaction.client, interaction.guild, match);
    await publishFormatVotePanel(interaction.client, await matchService.get(match.id));
    await message.delete().catch(() => undefined);
    await openNextQueue(interaction.client, queue.id);
    return;
  }
  await message.edit(buildQueueMessage(queue));
}

async function ensureRegistered(userId, displayName) {
  const current = await playerService.get(userId);
  const profile = current?.displayName ? current : await playerService.syncDisplayName({ discordId: userId, displayName });
  if (!profile.steamId64) throw new QueueError('LOGIN_REQUIRED', 'Vincule sua conta antes de entrar: use `/login` no Discord e depois `.login CODIGO` dentro do servidor. Assim que receber a confirmação, clique novamente em **Juntar-se à Fila**.');
  return profile;
}

export async function handleQueueButton(interaction) {
  const [, action, queueId] = interaction.customId.split(':');

  if (action === 'join') {
    await ensureQueueAllowed([interaction.user.id]);
    await ensureNotInActiveMatch(interaction.client, [interaction.user.id]);
    const parties = (await partyService.listForUser({ guildId: interaction.guildId, userId: interaction.user.id }))
      .filter((party) => party.captainId === interaction.user.id && party.members.length > 1);
    if (parties.length) {
      await interaction.reply(buildPartyQueueChoice(queueId, parties));
      return;
    }
    await ensureRegistered(interaction.user.id, interaction.member.displayName);
  }

  const queue = action === 'join'
    ? await queueService.join({
      queueId,
      userId: interaction.user.id,
      isBot: interaction.user.bot,
      voiceChannelId: interaction.member.voice.channelId,
    })
    : await queueService.leave({ queueId, userId: interaction.user.id });

  if (action === 'join') await notifyQueueThreshold(interaction.client, queue);

  if (queue.status === 'READY') {
    const match = await matchService.createFromQueue(queue.id);
    await interaction.deferUpdate();
    await createRoomOrRollback(interaction.client, interaction.guild, match);
    await publishFormatVotePanel(interaction.client, await matchService.get(match.id));
    await interaction.message.delete().catch(() => undefined);
    await openNextQueue(interaction.client, queue.id);
    return;
  }
  await interaction.update(buildQueueMessage(queue));
}

export async function handleQueueJoinChoice(interaction) {
  await ensureQueueAllowed([interaction.user.id]);
  const [, , queueId] = interaction.customId.split(':');
  await ensureRegistered(interaction.user.id, interaction.member.displayName);
  const queue = await queueService.join({ queueId, userId: interaction.user.id, isBot: interaction.user.bot, voiceChannelId: interaction.member.voice.channelId });
  await notifyQueueThreshold(interaction.client, queue);
  await publishQueue(interaction, queue);
  await interaction.update({ content: 'Você entrou sozinho na fila.', components: [] });
}

export async function handlePartyQueueSelect(interaction) {
  const [, , queueId] = interaction.customId.split(':');
  const party = await partyService.get(interaction.values[0]);
  if (!party || party.guildId !== interaction.guildId) throw new Error('Party não encontrada.');
  const resolved = await Promise.all(party.members.map(async (userId) => {
    const member = await interaction.guild.members.fetch(userId);
    await ensureRegistered(userId, member.displayName);
    return { userId, isBot: member.user.bot, voiceChannelId: member.voice.channelId };
  }));
  await ensureQueueAllowed(resolved.map((member) => member.userId));
  await ensureNotInActiveMatch(interaction.client, resolved.map((member) => member.userId));
  const queue = await queueService.joinParty({ queueId, captainId: interaction.user.id, party, members: resolved });
  await notifyQueueThreshold(interaction.client, queue);
  await publishQueue(interaction, queue);
  await interaction.update({ content: `Party **${party.name}** entrou na fila.`, components: [] });
}
