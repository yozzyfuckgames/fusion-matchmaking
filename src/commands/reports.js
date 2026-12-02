import { EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { configStore } from '../storage/configStore.js';
import { reportService } from '../services/reportService.js';

export function detailsEmbed({ report, punishmentHistory }) {
  const evidence = report.evidence.length ? report.evidence.map((entry, index) => `${index + 1}. ${entry.value}`).join('\n') : 'Nenhuma';
  const appeals = report.appeals.length ? report.appeals.map((entry, index) => `${index + 1}. ${entry.text}${entry.evidence ? ` — ${entry.evidence}` : ''}`).join('\n') : 'Nenhum';
  const punishments = punishmentHistory.length ? punishmentHistory.slice(-8).map((entry) => `${entry.appliedAt?.slice(0, 10)} · ${entry.reason} · ${entry.durationMinutes} min`).join('\n') : 'Nenhuma';
  return new EmbedBuilder().setColor(0xe67e22).setTitle(`${report.id} · ${report.status}`)
    .addFields(
      { name: 'Partida', value: report.matchId, inline: true },
      { name: 'Denunciante', value: `<@${report.reporterId}>`, inline: true },
      { name: 'Denunciado', value: `<@${report.targetId}>`, inline: true },
      { name: 'Motivo', value: report.reason.slice(0, 1024) },
      { name: 'Provas', value: evidence.slice(0, 1024) },
      { name: 'Recursos', value: appeals.slice(0, 1024) },
      { name: 'Histórico de punições', value: punishments.slice(0, 1024) },
    ).setTimestamp(new Date(report.updatedAt));
}

export const appealCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('recurso').setDescription('Envia recurso de uma denúncia recebida.')
    .addStringOption((o) => o.setName('relatorio').setDescription('Ex.: REPORT-000001').setRequired(true))
    .addStringOption((o) => o.setName('texto').setDescription('Explique o recurso.').setRequired(true).setMaxLength(1000))
    .addStringOption((o) => o.setName('evidencia').setDescription('Link de prova opcional.').setMaxLength(500)),
  async execute(interaction) {
    const report = await reportService.appeal({ id: interaction.options.getString('relatorio', true), authorId: interaction.user.id, text: interaction.options.getString('texto', true), evidence: interaction.options.getString('evidencia') });
    const config = await configStore.get();
    const channel = config.reportsChannelId ? await interaction.client.channels.fetch(config.reportsChannelId).catch(() => null) : null;
    await channel?.send({ content: `Novo recurso em **${report.id}** por <@${interaction.user.id}>.`, embeds: [detailsEmbed(await reportService.details(report.id))] });
    await interaction.reply({ content: `Recurso registrado em **${report.id}**.`, ephemeral: true });
  },
});

const statuses = ['ABERTO', 'EM_ANALISE', 'RESOLVIDO', 'REJEITADO'];
export const reportsAdminCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('relatorios').setDescription('Consulta e gerencia denúncias, provas, punições e recursos.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName('listar').setDescription('Lista os relatórios recentes.').addStringOption((o) => o.setName('status').setDescription('Filtrar por status.').addChoices(...statuses.map((value) => ({ name: value, value })))))
    .addSubcommand((s) => s.setName('ver').setDescription('Abre o histórico completo.').addStringOption((o) => o.setName('id').setDescription('ID do relatório.').setRequired(true)))
    .addSubcommand((s) => s.setName('atualizar').setDescription('Altera o estado do relatório.').addStringOption((o) => o.setName('id').setDescription('ID do relatório.').setRequired(true)).addStringOption((o) => o.setName('status').setDescription('Novo status.').setRequired(true).addChoices(...statuses.map((value) => ({ name: value, value })))).addStringOption((o) => o.setName('observacao').setDescription('Observação administrativa.').setMaxLength(500))),
  async execute(interaction) {
    const action = interaction.options.getSubcommand();
    if (action === 'listar') {
      const reports = await reportService.list(interaction.guildId, interaction.options.getString('status'));
      const content = reports.slice(0, 20).map((entry) => `**${entry.id}** · ${entry.status} · <@${entry.targetId}> · ${entry.matchId}`).join('\n') || 'Nenhum relatório encontrado.';
      await interaction.reply({ content, ephemeral: true }); return;
    }
    const id = interaction.options.getString('id', true);
    if (action === 'atualizar') await reportService.update({ id, adminId: interaction.user.id, status: interaction.options.getString('status', true), note: interaction.options.getString('observacao') });
    const details = await reportService.details(id);
    if (!details) throw new Error('Relatório não encontrado.');
    await interaction.reply({ embeds: [detailsEmbed(details)], ephemeral: true });
  },
});
