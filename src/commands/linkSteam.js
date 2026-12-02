import { SlashCommandBuilder } from 'discord.js';

import { playerService } from '../stats/playerService.js';

export const syncNameCommand = Object.freeze({
  data: new SlashCommandBuilder()
    .setName('sincronizarnome')
    .setDescription('Usa seu nome atual no Discord como nome obrigatório no CS:GO Legacy.'),
  async execute(interaction) {
    const player = await playerService.syncDisplayName({ discordId: interaction.user.id, displayName: interaction.member.displayName });
    await interaction.reply({ content: `Use exatamente **${player.displayName}** como nome no CS:GO Legacy.`, ephemeral: true });
  },
});

export const changeNameCommand = Object.freeze({
  data: new SlashCommandBuilder()
    .setName('mudarnome')
    .setDescription('Registra um nome único e tenta aplicá-lo no Discord.')
    .addStringOption((option) => option.setName('nome').setDescription('Nome que também será usado no CS:GO Legacy.').setRequired(true).setMaxLength(31)),
  async execute(interaction) {
    const requestedName = interaction.options.getString('nome', true);
    const player = await playerService.changeDisplayName({ discordId: interaction.user.id, displayName: requestedName });
    let nicknameChanged = false;
    if (interaction.member.manageable) {
      try {
        await interaction.member.setNickname(player.displayName, 'Nome competitivo Mix Discord');
        nicknameChanged = true;
      } catch {
        nicknameChanged = false;
      }
    }
    await interaction.reply({
      content: nicknameChanged
        ? `Seu nome único agora é **${player.displayName}**. Use o mesmo nome no CS:GO Legacy.`
        : `Seu nome único agora é **${player.displayName}**. Não consegui alterar seu apelido no Discord; altere-o manualmente e use o mesmo nome no CS:GO Legacy.`,
      ephemeral: true,
    });
  },
});
