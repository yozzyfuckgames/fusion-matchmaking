import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

import { buildQueueMessage } from '../interactions/queueView.js';
import { QueueError, queueService } from '../matchmaking/queueService.js';
import { configStore } from '../storage/configStore.js';
import { matchStore } from '../storage/matchStore.js';
import { cancelMatchIfRoomMissing } from '../services/matchCleanupService.js';

export const startQueueCommand = Object.freeze({
  data: new SlashCommandBuilder()
    .setName('startfila')
    .setDescription('Cria uma fila competitiva neste servidor.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((option) => option
      .setName('nome')
      .setDescription('Nome exibido na fila.')
      .setMaxLength(100)
      .setRequired(true))
    .addIntegerOption((option) => option
      .setName('players')
      .setDescription('Formato da partida; vazio usa o padrão configurado.')
      .addChoices(
        { name: '1v1', value: 2 },
        { name: '2v2', value: 4 },
        { name: '3v3', value: 6 },
        { name: '4v4', value: 8 },
        { name: '5v5', value: 10 },
      )
      .setRequired(false)),

  async execute(interaction) {
    const config = await configStore.get();
    if (config.maintenance?.enabled) throw new Error(`O MIX está em manutenção: ${config.maintenance.reason}`);
    if (!config.queueTextChannelId || !config.queueVoiceChannelId || !config.resultsChannelId || !config.adminResultsChannelId || !config.reportsChannelId || !config.auditChannelId || !config.matchCategoryId) {
      throw new Error('Os canais oficiais ainda não foram configurados. Use /configurarmix antes de criar uma fila.');
    }
    const [chat, call] = await Promise.all([
      interaction.guild.channels.fetch(config.queueTextChannelId),
      interaction.guild.channels.fetch(config.queueVoiceChannelId),
    ]);
    if (!chat?.isTextBased() || !call?.isVoiceBased()) throw new Error('A configuração de canais é inválida. Execute /configurarmix novamente.');
    const name = interaction.options.getString('nome', true);
    const requiredPlayers = interaction.options.getInteger('players') ?? config.queueSize ?? 10;
    const queueId = `QUEUE-${chat.id}`;

    let queue = await queueService.get(queueId);
    if (queue) {
      const existingMessage = queue.messageId
        ? await chat.messages.fetch(queue.messageId).catch(() => null)
        : null;
      if (existingMessage) {
        throw new QueueError('QUEUE_EXISTS', `Já existe uma fila ativa em ${chat}.`);
      }

      if (queue.status === 'LOCKED' && queue.matchId) {
        const match = await matchStore.get(queue.matchId);
        if (match && !['FINISHED', 'CANCELLED'].includes(match.state)) {
          await cancelMatchIfRoomMissing(interaction.client, match);
        }
        queue = await queueService.get(queueId);
        if (queue?.status === 'LOCKED') queue = await queueService.openNextMatch(queueId);
      }

      if (queue && ['OPEN', 'READY'].includes(queue.status)) {
        queue = await queueService.reset(queueId, 'MISSING_QUEUE_MESSAGE');
        queue = await queueService.reconfigure({
          queueId,
          name,
          requiredPlayers,
          requireVoiceChannel: config.requireVoiceChannel ?? true,
        });
      } else if (queue) {
        await queueService.remove(queueId);
        queue = null;
      }
    }

    if (!queue) {
      queue = await queueService.create({
        guildId: interaction.guildId,
        channelId: chat.id,
        voiceChannelId: call.id,
        name,
        requiredPlayers,
        requireVoiceChannel: config.requireVoiceChannel ?? true,
        createdBy: interaction.user.id,
      });
    }

    try {
      const message = await chat.send(buildQueueMessage(queue));
      await queueService.setMessageId(queue.id, message.id);
      await interaction.reply({ content: `Fila criada ou recuperada em ${chat}.`, flags: MessageFlags.Ephemeral });
    } catch (error) {
      await queueService.remove(queue.id);
      throw error;
    }
  },
});
