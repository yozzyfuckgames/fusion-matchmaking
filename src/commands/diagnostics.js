import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

import { gameServerService } from '../services/gameServerService.js';

export const diagnosticsCommand = Object.freeze({
  data: new SlashCommandBuilder()
    .setName('diagnostico')
    .setDescription('Verifica plugin, mapa, partida, jogadores, SourceTV e senha.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const report = await gameServerService.doctor();
    const mark = (value) => value ? 'OK' : 'FALHA';
    await interaction.editReply([
      `Plugin: ${report.version}`,
      `Mapa: ${report.map} (${mark(report.mapValid)})`,
      `Partida: ${report.matchPrepared ? report.matchId : 'nenhuma'} · revisão ${report.revision}`,
      `Placar: ${report.team1Score}-${report.team2Score}`,
      `Jogadores: ${report.activePlayers}/${report.expectedPlayers} · vinculados ${report.linkedPlayers}/${report.expectedPlayers}`,
      `SourceTV: ${mark(report.sourceTv)} · senha: ${mark(report.passwordConfigured)} · demo: ${mark(report.demoEnabled)}`,
      `Estado: knife=${report.knife} escolha=${report.sideChoice} live=${report.live} pausada=${report.paused} sub=${report.subRequired}`,
    ].join('\n'));
  },
});
