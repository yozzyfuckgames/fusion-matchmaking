import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { configStore } from '../storage/configStore.js';
import { resultAdminService } from '../services/resultAdminService.js';
import { mmrService } from '../services/mmrService.js';
import { publishPublicResult } from '../services/matchDiscordService.js';
import { matchStore } from '../storage/matchStore.js';
import { auditLogService } from '../services/auditLogService.js';

const matchOption = (o) => o.setName('match').setDescription('Match ID.').setRequired(true);
const playerOption = (o) => o.setName('jogador').setDescription('Jogador da partida.').setRequired(true);

export const resultAdminCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('resultado').setDescription('Revisa e publica resultados MIX.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName('mvp_partida').setDescription('Define o MVP geral.').addStringOption(matchOption).addUserOption(playerOption))
    .addSubcommand((s) => s.setName('mvp_time').setDescription('Define o MVP de um time.').addStringOption(matchOption).addIntegerOption((o) => o.setName('time').setDescription('Time 1/TR ou Time 2/CT.').setRequired(true).addChoices({ name: 'TR — Time 1', value: 1 }, { name: 'CT — Time 2', value: 2 })).addUserOption(playerOption))
    .addSubcommand((s) => s.setName('vencedor').setDescription('Corrige o vencedor e recalcula o Elo.').addStringOption(matchOption).addIntegerOption((o) => o.setName('time').setDescription('Vencedor correto.').setRequired(true).addChoices({ name: 'TR — Time 1', value: 1 }, { name: 'CT — Time 2', value: 2 })))
    .addSubcommand((s) => s.setName('reverter').setDescription('Remove a alteração de Elo desta partida.').addStringOption(matchOption).addStringOption((o) => o.setName('motivo').setDescription('Motivo da reversão.').setRequired(true)))
    .addSubcommand((s) => s.setName('publicar').setDescription('Publica ou atualiza o resultado público.').addStringOption(matchOption)),
  async execute(interaction) {
    const config = await configStore.get();
    if (!config.adminResultsChannelId || interaction.channelId !== config.adminResultsChannelId) throw new Error('Use este comando somente no canal administrativo de resultados.');
    const action = interaction.options.getSubcommand(); const matchId = interaction.options.getString('match', true);
    if (action === 'mvp_partida') await resultAdminService.setMvp(matchId, 'match', interaction.options.getUser('jogador', true).id);
    else if (action === 'mvp_time') await resultAdminService.setMvp(matchId, 'team', interaction.options.getUser('jogador', true).id, interaction.options.getInteger('time', true));
    else if (action === 'vencedor') await resultAdminService.setWinner(matchId, interaction.options.getInteger('time', true), interaction.user.id);
    else if (action === 'reverter') await mmrService.revertResult(matchId, { adminId: interaction.user.id, reason: interaction.options.getString('motivo', true) });
    else await publishPublicResult(interaction.client, matchId);
    if (action !== 'publicar') {
      const match = await matchStore.get(matchId);
      if (match.resultMessageId) await publishPublicResult(interaction.client, matchId);
    }
    const event = await auditLogService.record('RESULT_ADMIN_UPDATED', { guildId: interaction.guildId, adminId: interaction.user.id, matchId, action });
    await auditLogService.publish(interaction.client, event);
    await interaction.reply({ content: action === 'publicar' ? 'Resultado público publicado/atualizado.' : 'Resultado administrativo atualizado.', ephemeral: true });
  },
});
