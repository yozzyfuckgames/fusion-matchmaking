import { MessageFlags } from 'discord.js';

export async function handlePredictionButton(interaction) {
  await interaction.reply({ content: 'A votação de jogadores foi removida. O plugin do servidor define o vencedor pelo placar real.', flags: MessageFlags.Ephemeral });
}
