import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { configStore } from '../storage/configStore.js';
import { punishmentService } from '../services/punishmentService.js';
import { auditLogService } from '../services/auditLogService.js';

export const punishmentCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('punicao').setDescription('Gerencia suspensões da fila MIX.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName('aplicar').setDescription('Aplica punição progressiva.').addUserOption((o) => o.setName('jogador').setDescription('Jogador.').setRequired(true)).addStringOption((o) => o.setName('motivo').setDescription('Motivo.').setRequired(true).setMaxLength(300)).addIntegerOption((o) => o.setName('minutos').setDescription('Opcional; vazio usa progressão automática.').setMinValue(1).setMaxValue(525600)))
    .addSubcommand((s) => s.setName('remover').setDescription('Remove a suspensão ativa.').addUserOption((o) => o.setName('jogador').setDescription('Jogador.').setRequired(true)))
    .addSubcommand((s) => s.setName('status').setDescription('Consulta a suspensão.').addUserOption((o) => o.setName('jogador').setDescription('Jogador.').setRequired(true))),
  async execute(interaction) {
    const action = interaction.options.getSubcommand();
    const user = interaction.options.getUser('jogador', true);
    if (action === 'status') {
      const record = await punishmentService.get(user.id);
      await interaction.reply({ content: record ? `${user} está suspenso até <t:${Math.floor(Date.parse(record.expiresAt) / 1000)}:F>. Motivo: ${record.reason}` : `${user} não possui suspensão ativa.`, ephemeral: true });
      return;
    }
    const record = action === 'aplicar'
      ? await punishmentService.apply({ discordId: user.id, reason: interaction.options.getString('motivo', true), adminId: interaction.user.id, minutes: interaction.options.getInteger('minutos') })
      : await punishmentService.remove(user.id, interaction.user.id);
    const event = await auditLogService.record(action === 'aplicar' ? 'PUNISHMENT_APPLIED' : 'PUNISHMENT_REMOVED', { guildId: interaction.guildId, adminId: interaction.user.id, targetId: user.id, reason: record?.reason, expiresAt: record?.expiresAt });
    await auditLogService.publish(interaction.client, event);
    await interaction.reply({ content: action === 'aplicar' ? `${user} suspenso até <t:${Math.floor(Date.parse(record.expiresAt) / 1000)}:F>.` : `Suspensão de ${user} removida.`, ephemeral: true });
  },
});

export const maintenanceCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('manutencao').setDescription('Controla o modo manutenção MIX.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName('ativar').setDescription('Bloqueia novas filas.').addStringOption((o) => o.setName('motivo').setDescription('Motivo exibido.').setRequired(true).setMaxLength(300)))
    .addSubcommand((s) => s.setName('desativar').setDescription('Libera novas filas.'))
    .addSubcommand((s) => s.setName('status').setDescription('Mostra o estado atual.')),
  async execute(interaction) {
    const action = interaction.options.getSubcommand();
    if (action === 'status') {
      const value = (await configStore.get()).maintenance ?? { enabled: false };
      await interaction.reply({ content: value.enabled ? `🔧 Manutenção ativa: **${value.reason}**` : '✅ Manutenção desativada.', ephemeral: true });
      return;
    }
    const maintenance = action === 'ativar'
      ? { enabled: true, reason: interaction.options.getString('motivo', true), adminId: interaction.user.id, changedAt: new Date().toISOString() }
      : { enabled: false, reason: null, adminId: interaction.user.id, changedAt: new Date().toISOString() };
    await configStore.update((config) => ({ ...config, maintenance }));
    const event = await auditLogService.record(maintenance.enabled ? 'MAINTENANCE_ENABLED' : 'MAINTENANCE_DISABLED', { guildId: interaction.guildId, adminId: interaction.user.id, reason: maintenance.reason });
    await auditLogService.publish(interaction.client, event);
    await interaction.reply({ content: maintenance.enabled ? `🔧 Manutenção ativada: **${maintenance.reason}**` : '✅ Manutenção desativada.', ephemeral: true });
  },
});
