import { MessageFlags, SlashCommandBuilder } from 'discord.js';

import { loginService } from '../services/loginService.js';
import { playerService } from '../stats/playerService.js';

export const loginCommand = Object.freeze({
  data: new SlashCommandBuilder()
    .setName('login')
    .setDescription('Gera um código para vincular sua conta do jogo ao Discord.'),
  async execute(interaction) {
    let profile = await playerService.get(interaction.user.id);
    if (!profile?.displayName) {
      profile = await playerService.syncDisplayName({ discordId: interaction.user.id, displayName: interaction.member.displayName });
    }
    const login = await loginService.createCode(interaction.user.id);
    await interaction.reply({
      content: `Seu código é **${login.code}**. Entre no servidor e escreva \`.login ${login.code}\`, \`!login ${login.code}\` ou \`/login ${login.code}\`. Ele expira em 10 minutos e só pode ser usado uma vez.`,
      flags: MessageFlags.Ephemeral,
    });
  },
});
