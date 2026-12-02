import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { mixEmbed, MIX_COLORS } from '../ui/theme.js';

export function buildFormatVoteMessage(match) {
  const counts = { MD1: 0 };
  Object.values(match.formatVotes).forEach((format) => { counts[format] += 1; });
  const complete = match.state !== 'FORMAT_VOTE';
  return {
    embeds: [mixEmbed({ color: complete ? MIX_COLORS.success : MIX_COLORS.warning, title: `${match.id} · Escolha do formato` })
      .setDescription(complete ? `Formato definido: **${match.format}**` : `Votos: **${Object.keys(match.formatVotes).length} de ${match.players.length}**\nA votação encerra com maioria absoluta ou quando todos votarem. O voto pode ser alterado enquanto estiver aberta.`)
      .addFields(
        { name: 'MD1', value: `${counts.MD1} voto(s) · formato único`, inline: true },
      )],
    components: complete ? [] : [new ActionRowBuilder().addComponents(...['MD1'].map((format) => new ButtonBuilder()
      .setCustomId(`format:${format}:${match.id}`).setLabel(format).setStyle(ButtonStyle.Primary)))],
  };
}
