import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { mixEmbed, MIX_COLORS } from '../ui/theme.js';

export function buildCancelVote(result) {
  return {
    embeds: [mixEmbed({ color: result.cancelled ? MIX_COLORS.danger : MIX_COLORS.warning, title: `Cancelamento · ${result.match.id}` })
      .setDescription(result.cancelled ? '**Partida cancelada.** Os jogadores foram devolvidos à fila.' : `Votos favoráveis: **${result.yes} de ${result.required}**`)],
    components: result.cancelled ? [] : [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`cancel:yes:${result.match.id}`).setLabel('Cancelar partida').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`cancel:no:${result.match.id}`).setLabel('Manter partida').setStyle(ButtonStyle.Secondary),
    )],
  };
}
