import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { mixEmbed, MIX_COLORS } from '../ui/theme.js';

export function buildPartyInvite(party, invitedUserId) {
  return {
    content: `<@${invitedUserId}>`,
    embeds: [mixEmbed({ color: MIX_COLORS.purple, title: '🤝 Convite de party', description: `Você foi convidado para **${party.name}** por <@${party.captainId}>.\nAceite para jogar e entrar em filas como grupo.` })],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`party:accept:${party.id}`).setLabel('Aceitar convite').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`party:decline:${party.id}`).setLabel('Recusar').setStyle(ButtonStyle.Danger),
    )],
  };
}
