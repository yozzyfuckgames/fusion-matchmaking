import { EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { configStore } from '../storage/configStore.js';
import { matchStore } from '../storage/matchStore.js';
import { queueStore } from '../storage/queueStore.js';
import { serverPoolService } from '../services/serverPoolService.js';

export const statusCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('status').setDescription('Mostra filas, servidores livres e partidas em andamento.'),
  async execute(interaction) {
    await interaction.deferReply();
    const queues = (await queueStore.getAll()).filter((queue) => ['OPEN', 'READY'].includes(queue.status));
    const matches = [];
    for (const id of await matchStore.listIds()) {
      const match = await matchStore.get(id);
      if (match && !['FINISHED', 'CANCELLED'].includes(match.state)) matches.push(match);
    }
    const servers = await serverPoolService.list();
    const checks = await Promise.all(servers.map(async (server) => ({ server, online: await serverPoolService.test(server.id).then(() => true).catch(() => false) })));
    const free = checks.filter(({ server, online }) => online && server.enabled !== false && !server.maintenance && !server.reservation).length;
    const occupied = checks.filter(({ server }) => server.reservation).length;
    const offline = checks.filter(({ online }) => !online).length;
    const queueText = queues.length ? queues.map((queue) => `**${queue.name}**: ${queue.players.length}/${queue.requiredPlayers}`).join('\n') : 'Nenhuma fila aberta.';
    const matchText = matches.length ? matches.slice(0, 15).map((match) => `**${match.id}** · ${match.state} · ${match.server?.name ?? 'aguardando servidor'}`).join('\n') : 'Nenhuma partida em andamento.';
    const embed = new EmbedBuilder().setColor(0x2ecc71).setTitle('Status do Fusion Matchmaking').addFields(
      { name: 'Filas', value: queueText.slice(0, 1024) },
      { name: 'Servidores', value: `Livres e online: **${free}**\nOcupados: **${occupied}**\nOffline: **${offline}**`, inline: true },
      { name: 'Partidas em andamento', value: matchText.slice(0, 1024) },
    ).setTimestamp();
    await interaction.editReply({ embeds: [embed] });
  },
});

export const queueAlertSettingsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('alertafila').setDescription('Configura os avisos de ocupação da fila.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addBooleanOption((o) => o.setName('ativado').setDescription('Ativar avisos.').setRequired(true))
    .addStringOption((o) => o.setName('limites').setDescription('Números separados por vírgula, ex.: 7,8,9').setRequired(true).setMaxLength(30))
    .addRoleOption((o) => o.setName('cargo').setDescription('Cargo mencionado no aviso; vazio não menciona ninguém.')),
  async execute(interaction) {
    const thresholds = [...new Set(interaction.options.getString('limites', true).split(',').map((part) => Number(part.trim())).filter((value) => Number.isInteger(value) && value >= 1 && value <= 9))].sort((a, b) => a - b);
    if (!thresholds.length) throw new Error('Informe ao menos um limite válido entre 1 e 9.');
    const queueAlerts = { enabled: interaction.options.getBoolean('ativado', true), thresholds, roleId: interaction.options.getRole('cargo')?.id ?? null };
    await configStore.update((config) => ({ ...config, queueAlerts }));
    await interaction.reply({ content: `Alertas **${queueAlerts.enabled ? 'ativados' : 'desativados'}** em ${thresholds.join('/10, ')}/10${queueAlerts.roleId ? `, mencionando <@&${queueAlerts.roleId}>` : ''}.`, ephemeral: true });
  },
});

export const watchdogSettingsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('watchdog').setDescription('Configura a recuperação de partidas travadas.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addBooleanOption((o) => o.setName('ativado').setDescription('Ativar detecção.').setRequired(true))
    .addIntegerOption((o) => o.setName('recuperar_apos').setDescription('Minutos sem progresso antes da recuperação.').setRequired(true).setMinValue(3).setMaxValue(60))
    .addIntegerOption((o) => o.setName('cancelar_apos').setDescription('Minutos sem progresso antes do cancelamento.').setRequired(true).setMinValue(5).setMaxValue(180))
    .addIntegerOption((o) => o.setName('tentativas').setDescription('Máximo de recuperações.').setRequired(true).setMinValue(1).setMaxValue(5)),
  async execute(interaction) {
    const current = await configStore.get();
    const matchWatchdog = { ...(current.matchWatchdog ?? {}), enabled: interaction.options.getBoolean('ativado', true), staleMinutes: interaction.options.getInteger('recuperar_apos', true), cancelMinutes: interaction.options.getInteger('cancelar_apos', true), maxRecoveryAttempts: interaction.options.getInteger('tentativas', true), rconAlertFailures: current.matchWatchdog?.rconAlertFailures ?? 3, cancelOnConnectionFailure: current.matchWatchdog?.cancelOnConnectionFailure ?? true };
    if (matchWatchdog.cancelMinutes <= matchWatchdog.staleMinutes) throw new Error('O cancelamento deve ocorrer depois da primeira tentativa de recuperação.');
    await configStore.update((config) => ({ ...config, matchWatchdog }));
    await interaction.reply({ content: `Watchdog **${matchWatchdog.enabled ? 'ativado' : 'desativado'}**: recupera após ${matchWatchdog.staleMinutes} min e cancela após ${matchWatchdog.cancelMinutes} min.`, ephemeral: true });
  },
});
