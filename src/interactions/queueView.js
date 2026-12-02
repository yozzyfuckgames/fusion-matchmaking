import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
} from 'discord.js';

export function buildQueueMessage(queue) {
  const playerList = queue.players.length
    ? queue.players.map((playerId) => `<@${playerId}>`).join(', ')
    : 'Nenhum jogador na fila.';
  const ready = queue.status === 'READY' || queue.status === 'LOCKED';
  const activity = queue.lastActivity;
  const activityText = activity?.userId
    ? `**Jogador ${activity.type === 'LEAVE' ? 'saiu da' : 'entrou na'} fila!**\n<@${activity.userId}>`
    : '**Aguardando jogadores...**';

  const embed = new EmbedBuilder()
    .setColor(ready ? 0x2ecc71 : 0xff1f1f)
    .setTitle(`MIX | ${queue.name}`)
    .setDescription(`${activityText}\n\n\u200b\n**Fila ${queue.players.length}/${queue.requiredPlayers}**\n${playerList}`)
    .setTimestamp();

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`queue:join:${queue.id}`)
      .setLabel('Juntar-se à Fila')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(ready),
    new ButtonBuilder()
      .setCustomId(`queue:leave:${queue.id}`)
      .setLabel('Sair da fila')
      .setStyle(ButtonStyle.Danger),
  );

  return { embeds: [embed], components: [buttons] };
}
