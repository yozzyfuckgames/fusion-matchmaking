import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { adminService } from '../matches/adminService.js';
import { preparationService } from '../matches/preparationService.js';
import { configStore } from '../storage/configStore.js';
import { queueService } from '../matchmaking/queueService.js';
import { refreshQueueMessage } from '../services/queueMaintenanceService.js';
import { buildCancelVote } from '../interactions/cancelView.js';
import { auditLogService } from '../services/auditLogService.js';
import { matchStore } from '../storage/matchStore.js';
import { queueStore } from '../storage/queueStore.js';
import { cancelMatchIfRoomMissing, cleanupMatchChannels } from '../services/matchCleanupService.js';
import { movePlayersToTeamVoice } from '../services/teamVoiceService.js';

async function publishAdminAudit(interaction, type, details) {
  const event = await auditLogService.record(type, { guildId: interaction.guildId, adminId: interaction.user.id, ...details });
  await auditLogService.publish(interaction.client, event);
}

const matchOption = (o, autocomplete = false) => o.setName('match').setDescription('ID no formato MATCH-000001.').setRequired(true).setAutocomplete(autocomplete);

async function respondWithMatches(interaction, allowedStates = null) {
  const query = interaction.options.getFocused().toLocaleLowerCase('pt-BR');
  const matches = [];
  for (const id of (await matchStore.listIds()).reverse()) {
    const match = await matchStore.get(id);
    if (!match || (allowedStates && !allowedStates.has(match.state))) continue;
    if (!`${id} ${match.state}`.toLocaleLowerCase('pt-BR').includes(query)) continue;
    matches.push({ name: `${id} · ${match.state}`.slice(0, 100), value: id });
    if (matches.length === 25) break;
  }
  await interaction.respond(matches);
}

async function resolveMatchId(interaction, allowedStates) {
  const explicit = interaction.options.getString('match');
  if (explicit) return explicit;
  const candidates = [];
  for (const id of (await matchStore.listIds()).reverse()) {
    const match = await matchStore.get(id);
    if (!match || !allowedStates.has(match.state) || (interaction.guildId && match.guildId !== interaction.guildId)) continue;
    if (match.matchRoomChannelId === interaction.channelId) return id;
    candidates.push(id);
  }
  if (candidates.length === 1) return candidates[0];
  if (!candidates.length) throw new Error('Não existe partida aguardando jogadores para forçar o início.');
  throw new Error('Há mais de uma partida aguardando. Selecione o ID no campo `match`.');
}

async function requireQueueChannel(interaction) {
  const config = await configStore.get();
  if (!config.queueTextChannelId || interaction.channelId !== config.queueTextChannelId) throw new Error('Use este comando somente no chat oficial da fila.');
}

export const subCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('sub').setDescription('Substitui um jogador na partida.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((o) => matchOption(o, true)).addUserOption((o) => o.setName('sai').setDescription('Jogador que sai.').setRequired(true)).addUserOption((o) => o.setName('entra').setDescription('Jogador que entra.').setRequired(true)),
  async autocomplete(interaction) { await respondWithMatches(interaction, new Set(['WAITING_PLAYERS', 'KNIFE', 'LIVE', 'MAP_FINISHED'])); },
  async execute(interaction) {
    const match = await adminService.substitute({ matchId: interaction.options.getString('match', true), oldPlayerId: interaction.options.getUser('sai', true).id, newPlayerId: interaction.options.getUser('entra', true).id, adminId: interaction.user.id });
    await publishAdminAudit(interaction, 'SUBSTITUTION_ADMIN', { matchId: match.id });
    await interaction.reply({ content: `Substituição registrada em **${match.id}**.`, ephemeral: true });
  },
});

export const cancelCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('cancel').setDescription('Abre votação para cancelar uma partida.').addStringOption((o) => matchOption(o, true)),
  async autocomplete(interaction) { await respondWithMatches(interaction, new Set(['FORMAT_VOTE', 'SERVER_TYPE_VOTE', 'CAPTAIN_SELECTION', 'DRAFT', 'MAP_VETO', 'SERVER_PREPARING', 'WAITING_PLAYERS', 'KNIFE', 'LIVE', 'MAP_FINISHED'])); },
  async execute(interaction) {
    await requireQueueChannel(interaction);
    const result = await adminService.voteCancel({ matchId: interaction.options.getString('match', true), userId: interaction.user.id, vote: true });
    await interaction.reply(buildCancelVote(result));
    if (result.cancelled) {
      await cleanupMatchChannels(interaction.client, result.match);
      await refreshQueueMessage(interaction.client, await queueService.get(result.match.queueId));
    }
  },
});

export const cancelAdminCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('canceladm').setDescription('Cancela uma partida administrativamente.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((o) => matchOption(o, true)).addStringOption((o) => o.setName('motivo').setDescription('Motivo auditável.').setRequired(true).setMaxLength(300)),
  async autocomplete(interaction) { await respondWithMatches(interaction, new Set(['FORMAT_VOTE', 'SERVER_TYPE_VOTE', 'CAPTAIN_SELECTION', 'DRAFT', 'MAP_VETO', 'SERVER_PREPARING', 'WAITING_PLAYERS', 'KNIFE', 'LIVE', 'MAP_FINISHED'])); },
  async execute(interaction) {
    const match = await adminService.cancelAdmin({ matchId: interaction.options.getString('match', true), adminId: interaction.user.id, reason: interaction.options.getString('motivo', true) });
    await publishAdminAudit(interaction, 'MATCH_CANCELLED_ADMIN', { matchId: match.id, reason: interaction.options.getString('motivo', true) });
    await interaction.reply({ content: `Partida **${match.id}** cancelada.`, ephemeral: true });
    await cleanupMatchChannels(interaction.client, match);
    await refreshQueueMessage(interaction.client, await queueService.get(match.queueId));
  },
});

export const revertCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('revert').setDescription('Reverte o MMR de um resultado incorreto.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption(matchOption).addStringOption((o) => o.setName('motivo').setDescription('Motivo auditável.').setRequired(true).setMaxLength(300)),
  async execute(interaction) {
    const match = await adminService.revert({ matchId: interaction.options.getString('match', true), adminId: interaction.user.id, reason: interaction.options.getString('motivo', true) });
    await publishAdminAudit(interaction, 'MMR_REVERTED_ADMIN', { matchId: match.id, reason: interaction.options.getString('motivo', true) });
    await interaction.reply({ content: `MMR de **${match.id}** revertido sem apagar o histórico.`, ephemeral: true });
  },
});

export const forceStartCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('forcarinicio').setDescription('Força o início do knife sem aguardar todos os ready.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((o) => o.setName('match').setDescription('Partida; vazio usa a partida deste canal ou a única aguardando.').setAutocomplete(true)),
  async autocomplete(interaction) { await respondWithMatches(interaction, new Set(['WAITING_PLAYERS'])); },
  async execute(interaction) {
    const matchId = await resolveMatchId(interaction, new Set(['WAITING_PLAYERS']));
    const match = await preparationService.forceStart(matchId, interaction.user.id);
    const voiceResult = interaction.guild ? await movePlayersToTeamVoice(interaction.guild, match) : { moved: [] };
    await publishAdminAudit(interaction, 'MATCH_FORCE_STARTED', { matchId: match.id });
    await interaction.reply({ content: `Início da partida **${match.id}** forçado. O knife foi iniciado e ${voiceResult.moved.length} jogador(es) foram movidos para as calls dos times.`, ephemeral: true });
  },
});

async function officialQueueId() {
  const config = await configStore.get();
  if (!config.queueTextChannelId) throw new Error('Os canais MIX ainda não foram configurados.');
  return `QUEUE-${config.queueTextChannelId}`;
}

async function removableQueue(interaction) {
  const direct = await queueService.get(`QUEUE-${interaction.channelId}`);
  if (direct?.guildId === interaction.guildId) return direct;
  const config = await configStore.get();
  if (config.queueTextChannelId) {
    const configured = await queueService.get(`QUEUE-${config.queueTextChannelId}`);
    if (configured?.guildId === interaction.guildId) return configured;
  }
  const candidates = [];
  for (const id of await queueStore.listIds()) {
    const queue = await queueStore.get(id);
    if (queue?.guildId === interaction.guildId && queue.status !== 'CLOSED') candidates.push(queue);
  }
  if (candidates.length === 1) return candidates[0];
  if (!candidates.length) throw new Error('Não existe fila ativa neste servidor.');
  throw new Error('Existe mais de uma fila ativa. Use /removerfila no chat da fila que deseja remover.');
}

export const resetQueueCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('resetarfila').setDescription('Esvazia e reabre a fila oficial.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  async execute(interaction) {
    const queueId = await officialQueueId();
    let current = await queueService.get(queueId);
    if (current?.status === 'LOCKED' && current.matchId) {
      const match = await matchStore.get(current.matchId);
      if (match && !['FINISHED', 'CANCELLED'].includes(match.state)) {
        await cancelMatchIfRoomMissing(interaction.client, match);
      }
      current = await queueService.get(queueId);
      if (current?.status === 'LOCKED' && (!match || ['FINISHED', 'CANCELLED'].includes(match.state))) {
        current = await queueService.openNextMatch(queueId);
      }
    }
    if (current?.status === 'LOCKED' && !current.matchId) current = await queueService.openNextMatch(queueId);
    const queue = await queueService.reset(queueId, 'ADMIN_RESET');
    await publishAdminAudit(interaction, 'QUEUE_RESET', { queueId: queue.id });
    await refreshQueueMessage(interaction.client, queue);
    await interaction.reply({ content: 'Fila esvaziada e reaberta.', ephemeral: true });
  },
});

export const removeQueueCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('removerfila').setDescription('Remove a fila antiga para permitir configurá-la em outro chat.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  async execute(interaction) {
    const queue = await removableQueue(interaction);
    if (queue.status === 'LOCKED') throw new Error('A fila já está reservada para uma partida. Cancele ou finalize a partida antes de removê-la.');
    const queueId = queue.id;
    const channel = await interaction.guild.channels.fetch(queue.channelId).catch(() => null);
    const message = queue.messageId && channel?.isTextBased() ? await channel.messages.fetch(queue.messageId).catch(() => null) : null;
    await message?.delete().catch(() => undefined);
    await queueService.remove(queueId);
    await publishAdminAudit(interaction, 'QUEUE_REMOVED', { queueId });
    await interaction.reply({ content: 'Fila removida deste chat. Use /startfila para criar outra.', ephemeral: true });
  },
});

export const reconfigureQueueCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('reconfigurarfila').setDescription('Altera a fila existente no chat oficial.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((o) => o.setName('nome').setDescription('Novo nome exibido.').setMaxLength(100))
    .addIntegerOption((o) => o.setName('jogadores').setDescription('Formato da partida.').addChoices(
      { name: '1v1', value: 2 }, { name: '2v2', value: 4 }, { name: '3v3', value: 6 }, { name: '4v4', value: 8 }, { name: '5v5', value: 10 },
    ))
    .addBooleanOption((o) => o.setName('exigircall').setDescription('Exigir entrada na call da fila.')),
  async execute(interaction) {
    await requireQueueChannel(interaction);
    const queue = await queueService.reconfigure({
      queueId: await officialQueueId(),
      name: interaction.options.getString('nome') ?? undefined,
      requiredPlayers: interaction.options.getInteger('jogadores') ?? undefined,
      requireVoiceChannel: interaction.options.getBoolean('exigircall') ?? undefined,
    });
    await refreshQueueMessage(interaction.client, queue);
    await publishAdminAudit(interaction, 'QUEUE_RECONFIGURED', { queueId: queue.id, name: queue.name, requiredPlayers: queue.requiredPlayers, requireVoiceChannel: queue.requireVoiceChannel });
    await interaction.reply({ content: `Fila reconfigurada: **${queue.name}**, ${queue.requiredPlayers / 2}v${queue.requiredPlayers / 2}, call ${queue.requireVoiceChannel ? 'obrigatória' : 'opcional'}.`, ephemeral: true });
  },
});

export const removeFromQueueCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('tirardafila').setDescription('Remove um jogador da fila oficial.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addUserOption((o) => o.setName('jogador').setDescription('Jogador que será removido.').setRequired(true)),
  async execute(interaction) {
    const user = interaction.options.getUser('jogador', true);
    const queue = await queueService.removePlayer({ queueId: await officialQueueId(), userId: user.id });
    await publishAdminAudit(interaction, 'QUEUE_PLAYER_REMOVED', { queueId: queue.id, targetId: user.id });
    await refreshQueueMessage(interaction.client, queue);
    await interaction.reply({ content: `${user} foi removido da fila.`, ephemeral: true });
  },
});
