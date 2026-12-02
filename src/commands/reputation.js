import { SlashCommandBuilder } from 'discord.js';
import { reputationService } from '../services/reputationService.js';
import { playerStore } from '../storage/playerStore.js';

export const fairPlayCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('fairplay').setDescription('Avalia o fair play de um jogador após uma partida.')
    .addStringOption((o) => o.setName('match').setDescription('Match ID concluído.').setRequired(true))
    .addUserOption((o) => o.setName('jogador').setDescription('Jogador que será avaliado.').setRequired(true))
    .addIntegerOption((o) => o.setName('nota').setDescription('Nota de fair play, de 1 a 5.').setRequired(true).setMinValue(1).setMaxValue(5))
    .addStringOption((o) => o.setName('comentario').setDescription('Comentário opcional.').setMaxLength(300)),
  async execute(interaction) {
    const result = await reputationService.rate({
      matchId: interaction.options.getString('match', true),
      authorId: interaction.user.id,
      targetId: interaction.options.getUser('jogador', true).id,
      score: interaction.options.getInteger('nota', true),
      comment: interaction.options.getString('comentario'),
    });
    await interaction.reply({ content: `Avaliação registrada. Reputação atual: **${result.average}/5** em **${result.count}** avaliação(ões).`, ephemeral: true });
  },
});

export const reputationCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('reputacao').setDescription('Consulta a reputação/fair play de um jogador.')
    .addUserOption((o) => o.setName('jogador').setDescription('Jogador; vazio mostra a sua reputação.')),
  async execute(interaction) {
    const user = interaction.options.getUser('jogador') ?? interaction.user;
    const profile = await playerStore.get(user.id);
    const reputation = profile?.reputation ?? { average: 0, count: 0 };
    await interaction.reply({ content: `${user} possui reputação **${Number(reputation.average).toFixed(2)}/5** em **${reputation.count}** avaliação(ões).` });
  },
});
