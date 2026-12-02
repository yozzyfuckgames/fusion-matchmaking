import { mixEmbed, MIX_COLORS } from '../ui/theme.js';

export function buildPredictionPanel(match) {
  const closed = ['FINISHED', 'CANCELLED'].includes(match.state);
  const teamList = (ids) => ids.map((id) => `<@${id}>`).join('\n') || 'Time vazio.';
  const latestMap = match.mapResults?.at(-1);
  const score = latestMap ? `${latestMap.team1Score} - ${latestMap.team2Score}` : 'Aguardando o servidor';
  const result = match.winner ? `Time ${match.winner}` : match.tie ? 'Empate' : closed ? 'Partida cancelada' : 'Ainda não definido';
  const embed = mixEmbed({ color: closed ? MIX_COLORS.secondary : MIX_COLORS.primary, title: `${match.id} · Resultado do servidor` })
    .setDescription('O placar e o vencedor são informados automaticamente pelo plugin do servidor.')
    .addFields(
      { name: 'Time 1', value: teamList(match.teams.team1), inline: true },
      { name: 'Time 2', value: teamList(match.teams.team2), inline: true },
      { name: '\u200b', value: '\u200b', inline: true },
      { name: 'Placar', value: score, inline: true },
      { name: 'Vencedor', value: result, inline: true },
      { name: 'Estado', value: match.state, inline: true },
    );
  return { embeds: [embed], components: [] };
}
