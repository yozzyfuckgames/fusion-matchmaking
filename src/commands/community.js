import { ActionRowBuilder, ChannelSelectMenuBuilder, ChannelType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { configStore } from '../storage/configStore.js';
import { auditLogService } from '../services/auditLogService.js';
import { seasonService } from '../services/seasonService.js';
import { gameServerService } from '../services/gameServerService.js';
import { syncAllLevelRoles } from '../services/levelRoleService.js';
import { reportService } from '../services/reportService.js';
import { detailsEmbed } from './reports.js';
import { queueStore } from '../storage/queueStore.js';

export const configureMixCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('configurarmix').setDescription('Configura os canais oficiais do sistema MIX.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  async execute(interaction) {
    await interaction.reply({ ...buildMixConfigStep(0), flags: MessageFlags.Ephemeral });
  },
});

const configurationSteps = Object.freeze([
  { key: 'queueTextChannelId', label: 'chat oficial da fila', type: ChannelType.GuildText },
  { key: 'queueVoiceChannelId', label: 'call obrigatória da fila', type: ChannelType.GuildVoice },
  { key: 'resultsChannelId', label: 'canal de resultados e demos', type: ChannelType.GuildText },
  { key: 'adminResultsChannelId', label: 'canal privado de revisão dos resultados', type: ChannelType.GuildText },
  { key: 'reportsChannelId', label: 'canal privado de denúncias', type: ChannelType.GuildText },
  { key: 'auditChannelId', label: 'canal privado de auditoria', type: ChannelType.GuildText },
  { key: 'matchCategoryId', label: 'categoria das salas de partida', type: ChannelType.GuildCategory },
]);

function buildMixConfigStep(index) {
  const step = configurationSteps[index];
  return {
    content: `**Configuração MIX — passo ${index + 1}/${configurationSteps.length}**\nSelecione o ${step.label}.`,
    components: [new ActionRowBuilder().addComponents(new ChannelSelectMenuBuilder()
      .setCustomId(`mixconfig:${index}`).setPlaceholder(`Selecionar ${step.label}`).setChannelTypes(step.type).setMinValues(1).setMaxValues(1))],
  };
}

export async function handleMixConfigSelect(interaction) {
  const index = Number.parseInt(interaction.customId.split(':')[1], 10);
  const step = configurationSteps[index];
  if (!step || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) throw new Error('Você não pode alterar a configuração MIX.');
  await interaction.deferUpdate();
  if (step.key === 'queueTextChannelId') {
    const currentConfig = await configStore.get();
    const newChannelId = interaction.values[0];
    if (currentConfig.queueTextChannelId && currentConfig.queueTextChannelId !== newChannelId) {
      const oldQueueId = `QUEUE-${currentConfig.queueTextChannelId}`;
      const oldQueue = await queueStore.get(oldQueueId);
      if (oldQueue?.status === 'LOCKED') throw new Error('A fila antiga está reservada para uma partida. Cancele ou finalize a partida antes de trocar o chat.');
      if (oldQueue) {
        const oldChannel = await interaction.guild.channels.fetch(oldQueue.channelId).catch(() => null);
        const oldMessage = oldQueue.messageId && oldChannel?.isTextBased()
          ? await oldChannel.messages.fetch(oldQueue.messageId).catch(() => null)
          : null;
        await oldMessage?.delete().catch(() => undefined);
        await queueStore.remove(oldQueueId);
      }
    }
  }
  await configStore.update((config) => ({ ...config, [step.key]: interaction.values[0] }));
  const next = index + 1;
  if (next < configurationSteps.length) {
    await interaction.editReply(buildMixConfigStep(next));
    return;
  }
  const roles = await syncAllLevelRoles(interaction.guild);
  const event = await auditLogService.record('MIX_CONFIGURED', { guildId: interaction.guildId, adminId: interaction.user.id, levelRoles: Object.values(roles).join(',') });
  await auditLogService.publish(interaction.client, event);
  await interaction.editReply({ content: '**Configuração MIX concluída.** Os canais e cargos `Level 1` até `Level 10` foram criados/sincronizados e `/startfila` está liberado.', components: [] });
}

export const reportCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('reportar').setDescription('Envia uma denúncia para a moderação.')
    .addUserOption((o) => o.setName('jogador').setDescription('Jogador denunciado.').setRequired(true))
    .addStringOption((o) => o.setName('motivo').setDescription('Explique o ocorrido.').setRequired(true).setMaxLength(1000))
    .addStringOption((o) => o.setName('match').setDescription('Match ID relacionado.').setRequired(true))
    .addStringOption((o) => o.setName('evidencia').setDescription('Link da evidência.').setRequired(false).setMaxLength(500)),
  async execute(interaction) {
    const config = await configStore.get();
    if (!config.reportsChannelId) throw new Error('O canal de denúncias ainda não foi configurado.');
    const target = interaction.options.getUser('jogador', true); const matchId = interaction.options.getString('match', true);
    const reason = interaction.options.getString('motivo', true); const evidence = interaction.options.getString('evidencia');
    const report = await reportService.create({ guildId: interaction.guildId, reporterId: interaction.user.id, targetId: target.id, matchId, reason, evidence });
    const channel = await interaction.guild.channels.fetch(config.reportsChannelId);
    await channel.send({ embeds: [detailsEmbed(await reportService.details(report.id))] });
    await auditLogService.record('PLAYER_REPORTED', { guildId: interaction.guildId, reporterId: interaction.user.id, targetId: target.id, matchId, reason, evidence });
    await interaction.reply({ content: `Denúncia **${report.id}** enviada para a moderação. Guarde esse número.`, ephemeral: true });
  },
});

export const seasonCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('temporada').setDescription('Gerencia as temporadas MIX.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName('status').setDescription('Mostra a temporada atual.'))
    .addSubcommand((s) => s.setName('iniciar').setDescription('Arquiva a temporada e reinicia o ranking.').addStringOption((o) => o.setName('nome').setDescription('Nome da nova temporada.').setRequired(true).setMaxLength(80))),
  async execute(interaction) {
    const action = interaction.options.getSubcommand();
    const season = action === 'iniciar' ? await seasonService.start(interaction.options.getString('nome', true)) : await seasonService.current();
    if (action === 'iniciar') await syncAllLevelRoles(interaction.guild);
    await interaction.reply({ content: action === 'iniciar'
      ? `Temporada **${season.name}** iniciada. O soft reset foi aplicado e todos deverão completar 10 partidas de colocação com ELO oculto.`
      : `Temporada ativa: **${season.name}** (${season.id}).`, ephemeral: true });
  },
});

export const overtimeCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('prorrogacao').setDescription('Configura a prorrogação MIX.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName('status').setDescription('Mostra a configuração atual.'))
    .addSubcommand((s) => s.setName('configurar').setDescription('Altera a prorrogação iniciada no 12-12.')
      .addBooleanOption((o) => o.setName('ativada').setDescription('Ativar overtime no 12-12.').setRequired(true))
      .addIntegerOption((o) => o.setName('rounds_por_lado').setDescription('MR da prorrogação.').setMinValue(1).setMaxValue(15).setRequired(true))
      .addIntegerOption((o) => o.setName('dinheiro').setDescription('Dinheiro inicial do overtime.').setMinValue(800).setMaxValue(16000).setRequired(true))),
  async execute(interaction) {
    const action = interaction.options.getSubcommand(); const config = await configStore.get();
    let overtime = config.overtime ?? { enabled: true, roundsPerSide: 3, startMoney: 10000 };
    if (action === 'configurar') {
      overtime = { enabled: interaction.options.getBoolean('ativada', true), roundsPerSide: interaction.options.getInteger('rounds_por_lado', true), startMoney: interaction.options.getInteger('dinheiro', true) };
      await configStore.update((current) => ({ ...current, overtime }));
      await gameServerService.configureOvertime(overtime);
    }
    await interaction.reply({ content: `Prorrogação: **${overtime.enabled ? 'ativada' : 'desativada'}** · MR${overtime.roundsPerSide} · $${overtime.startMoney}. Em caso de empate, novas prorrogações são abertas até existir vencedor.`, ephemeral: true });
  },
});
