import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { mixEmbed, MIX_COLORS } from '../ui/theme.js';

export function buildServerTypeVoteMessage(match) {
  const votes = Object.values(match.serverTypeVotes ?? {});
  const normal = votes.filter((vote) => vote === 'NORMAL').length;
  const fps = votes.filter((vote) => vote === 'FPS').length;
  const complete = match.state !== 'SERVER_TYPE_VOTE';
  return {
    embeds: [mixEmbed({ color: complete ? MIX_COLORS.success : MIX_COLORS.warning, title: `${match.id} · Tipo de servidor` })
      .setDescription(complete ? `Tipo escolhido: **${match.serverType === 'FPS' ? 'FPS' : 'Normal'}**` : `Escolha onde a partida será jogada. Votos: **${votes.length} de ${match.players.length}**. Em empate ou fim do prazo, **Normal** tem prioridade.`)
      .addFields({ name: 'Servidor normal', value: `${normal} voto(s)`, inline: true }, { name: 'Servidor FPS', value: `${fps} voto(s)`, inline: true })],
    components: complete ? [] : [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`servertype:NORMAL:${match.id}`).setLabel('Normal').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`servertype:FPS:${match.id}`).setLabel('FPS').setStyle(ButtonStyle.Primary),
    )],
  };
}
