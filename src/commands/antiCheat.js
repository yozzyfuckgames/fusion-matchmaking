import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { antiCheatEvidenceStore } from '../storage/antiCheatEvidenceStore.js';
import { antiCheatConfigStore } from '../storage/antiCheatConfigStore.js';
import { attachScreenshotEvidence, pollAntiCheatEvidence, publishAntiCheatReview } from '../services/antiCheatWebhookService.js';
import { antiCheatMetrics, getAntiCheatCase, reviewAntiCheatCase } from '../services/antiCheatCaseService.js';

export const antiCheatCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('anticheat').setDescription('Consulta as provas do Fusion Anti-Cheat.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName('status').setDescription('Mostra o estado e a quantidade de provas.'))
    .addSubcommand((s) => s.setName('testar').setDescription('Consulta agora todos os servidores.'))
    .addSubcommand((s) => s.setName('caso').setDescription('Mostra um caso e suas provas agrupadas.')
      .addStringOption((o) => o.setName('id').setDescription('Ex.: FAC-000001').setRequired(true).setMaxLength(20)))
    .addSubcommand((s) => s.setName('revisar').setDescription('Registra a decisão administrativa de um caso.')
      .addStringOption((o) => o.setName('id').setDescription('Ex.: FAC-000001').setRequired(true).setMaxLength(20))
      .addStringOption((o) => o.setName('decisao').setDescription('Resultado da revisão.').setRequired(true)
        .addChoices(
          { name: 'Confirmado', value: 'CONFIRMED' }, { name: 'Falso positivo', value: 'FALSE_POSITIVE' },
          { name: 'Inconclusivo', value: 'INCONCLUSIVE' }, { name: 'Punido', value: 'PUNISHED' }, { name: 'Reabrir', value: 'OPEN' },
        ))
      .addStringOption((o) => o.setName('observacao').setDescription('Justificativa da decisão.').setMaxLength(800)))
    .addSubcommand((s) => s.setName('metricas').setDescription('Mostra precisão, detectores, bans e casos.'))
    .addSubcommand((s) => s.setName('screenshot').setDescription('Anexa uma screenshot a uma evidência automática.')
      .addStringOption((o) => o.setName('evento').setDescription('ID mostrado no webhook, ex.: primary:15:1792450000').setRequired(true).setMaxLength(100))
      .addAttachmentOption((o) => o.setName('imagem').setDescription('PNG, JPG ou WEBP.').setRequired(true))
      .addStringOption((o) => o.setName('observacao').setDescription('Contexto para a análise.').setMaxLength(500))),
  async execute(interaction) {
    const action = interaction.options.getSubcommand();
    if (action === 'status') {
      const [settings, evidence] = await Promise.all([antiCheatConfigStore.read(), antiCheatEvidenceStore.read()]);
      const events = Object.values(evidence.events ?? {});
      const bans = events.filter((event) => event.eventType === 'BAN').length;
      const accusations = events.length - bans;
      await interaction.reply({ content: `FusionAC: **${settings.enabled ? 'ativado' : 'desativado'}**\nWebhook: **${settings.webhookUrl ? 'configurado' : 'ausente'}**\nConsulta: **${settings.pollSeconds ?? 5}s**\nAcusações mantidas: **${accusations}**\nBans mantidos: **${bans}**\nAs configurações só podem ser alteradas em \`data/config_anticheat.json\`.`, ephemeral: true });
      return;
    }
    if (action === 'testar') {
      await interaction.deferReply({ ephemeral: true });
      const result = await pollAntiCheatEvidence();
      await interaction.editReply(`Servidores consultados: **${result.polled}**. Novas evidências enviadas: **${result.delivered}**.`);
      return;
    }
    if (action === 'caso') {
      const record = await getAntiCheatCase(interaction.options.getString('id', true));
      const detectors = Object.entries(record.detectors).sort((a, b) => b[1] - a[1]).map(([name, count]) => `${name}: ${count}`).join(', ');
      const demos = record.demoRefs.length ? record.demoRefs.slice(-5).map((value) => `• \`${value}\``).join('\n') : 'Nenhuma demo identificada.';
      const latest = record.events.slice(-5).map((event) => `• ${event.eventType} · **${event.detector}** · tick ${event.demoTick}`).join('\n');
      const screenshots = record.events.reduce((total, event) => total + (event.screenshots?.length ?? 0), 0);
      await interaction.reply({ content: `**${record.id} · ${record.status}**\nJogador: **${record.playerName}** · \`${record.steamId64}\`\nConfiança: **${record.confidence}% · ${record.confidenceLevel}**\nReincidências: **${record.recurrence}** · eventos: **${record.eventIds.length}** · screenshots: **${screenshots}**\nDetectores: ${detectors || 'nenhum'}\n\n**Demos/trechos**\n${demos}\n\n**Últimos eventos**\n${latest || 'Nenhum.'}`, ephemeral: true });
      return;
    }
    if (action === 'revisar') {
      const record = await reviewAntiCheatCase({ caseId: interaction.options.getString('id', true), decision: interaction.options.getString('decisao', true), adminId: interaction.user.id, note: interaction.options.getString('observacao') });
      let published = false;
      try { published = await publishAntiCheatReview(record); } catch (error) { console.warn(`[FusionAC] Revisão ${record.id} salva, mas webhook falhou: ${error.message}`); }
      await interaction.reply({ content: `Caso **${record.id}** atualizado para **${record.status}** e registrado no histórico.${published ? ' Revisão enviada ao webhook.' : ' O webhook não recebeu a revisão; o registro local foi preservado.'}`, ephemeral: true });
      return;
    }
    if (action === 'metricas') {
      const metrics = await antiCheatMetrics();
      const detectors = Object.entries(metrics.byDetector).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, count]) => `${name}: ${count}`).join(', ');
      await interaction.reply({ content: `**Métricas do FusionAC**\nEventos: **${metrics.totalEvents}** · acusações: **${metrics.accusations}** · bans: **${metrics.bans}** · bans confirmados: **${metrics.confirmedBans}**\nCasos: **${metrics.cases}** · abertos: **${metrics.openCases}** · confirmados: **${metrics.reviewed.CONFIRMED}** · falsos positivos: **${metrics.falsePositiveCases}** · inconclusivos: **${metrics.reviewed.INCONCLUSIVE}** · punidos: **${metrics.reviewed.PUNISHED}**\nPrecisão entre revisões conclusivas: **${metrics.precisionPercent === null ? 'sem dados' : `${metrics.precisionPercent}%`}**\nEventos agrupados pelo antispam: **${metrics.suppressed}**\nDetectores: ${detectors || 'sem dados'}`, ephemeral: true });
      return;
    }
    const screenshot = await attachScreenshotEvidence({
      eventId: interaction.options.getString('evento', true), attachment: interaction.options.getAttachment('imagem', true),
      adminId: interaction.user.id, note: interaction.options.getString('observacao'),
    });
    await interaction.reply({ content: `Screenshot **${screenshot.name}** anexada à prova e enviada ao webhook.`, ephemeral: true });
  },
});
