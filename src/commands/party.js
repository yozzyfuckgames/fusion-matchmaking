import { EmbedBuilder, SlashCommandBuilder } from 'discord.js';

import { buildPartyInvite } from '../interactions/partyInviteView.js';
import { partyService } from '../parties/partyService.js';

const withName = (subcommand) => subcommand.addStringOption((option) => option
  .setName('nome').setDescription('Nome da party.').setRequired(true).setMaxLength(50));
const withUser = (subcommand) => subcommand.addUserOption((option) => option
  .setName('user').setDescription('Jogador.').setRequired(true));

function partyEmbed(party) {
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(party.name)
    .addFields(
      { name: 'Capitão', value: `<@${party.captainId}>`, inline: true },
      { name: 'Membros', value: party.members.map((id) => `<@${id}>`).join('\n') || 'Nenhum' },
      { name: 'Convites pendentes', value: party.invites.map((id) => `<@${id}>`).join('\n') || 'Nenhum' },
    );
}

export const partyCommand = Object.freeze({
  data: new SlashCommandBuilder()
    .setName('party').setDescription('Gerencia parties competitivas.')
    .addSubcommand((sub) => withName(sub.setName('create').setDescription('Cria uma party.')))
    .addSubcommand((sub) => withUser(withName(sub.setName('invite').setDescription('Convida um jogador.'))))
    .addSubcommand((sub) => withName(sub.setName('leave').setDescription('Sai de uma party.')))
    .addSubcommand((sub) => withName(sub.setName('disband').setDescription('Desfaz uma party.')))
    .addSubcommand((sub) => sub.setName('list').setDescription('Lista suas parties e convites.'))
    .addSubcommand((sub) => withName(sub.setName('view').setDescription('Exibe uma party.')))
    .addSubcommand((sub) => withUser(withName(sub.setName('captain').setDescription('Transfere a capitania.'))))
    .addSubcommand((sub) => withName(sub.setName('join').setDescription('Aceita um convite pelo nome.')))
    .addSubcommand((sub) => withName(sub.setName('clear').setDescription('Remove membros e convites.')))
    .addSubcommand((sub) => withUser(withName(sub.setName('kick').setDescription('Expulsa um membro.')))),

  async execute(interaction) {
    const action = interaction.options.getSubcommand();
    const name = interaction.options.getString('nome');
    const user = interaction.options.getUser('user');
    const base = { guildId: interaction.guildId, nameOrId: name };
    let party;

    if (action === 'create') party = await partyService.create({ guildId: interaction.guildId, name, captainId: interaction.user.id });
    if (action === 'invite') {
      party = await partyService.invite({ ...base, captainId: interaction.user.id, userId: user.id, isBot: user.bot });
      await interaction.channel.send(buildPartyInvite(party, user.id));
      await interaction.reply({ content: `Convite enviado para ${user}.`, ephemeral: true });
      return;
    }
    if (action === 'leave') party = await partyService.leave({ ...base, userId: interaction.user.id });
    if (action === 'disband') party = await partyService.disband({ ...base, captainId: interaction.user.id });
    if (action === 'view') party = await partyService.view(base);
    if (action === 'captain') party = await partyService.setCaptain({ ...base, captainId: interaction.user.id, userId: user.id });
    if (action === 'join') party = await partyService.join({ ...base, userId: interaction.user.id });
    if (action === 'clear') party = await partyService.clear({ ...base, captainId: interaction.user.id });
    if (action === 'kick') party = await partyService.kick({ ...base, captainId: interaction.user.id, userId: user.id });

    if (action === 'list') {
      const parties = await partyService.listForUser({ guildId: interaction.guildId, userId: interaction.user.id });
      const text = parties.length ? parties.map((item) => `**${item.name}** — ${item.members.includes(interaction.user.id) ? 'membro' : 'convite pendente'}`).join('\n') : 'Você não participa de nenhuma party.';
      await interaction.reply({ embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle('Suas parties').setDescription(text)], ephemeral: true });
      return;
    }

    if (action === 'disband') {
      await interaction.reply({ content: `Party **${party.name}** desfeita.`, ephemeral: true });
      return;
    }
    await interaction.reply({ embeds: [partyEmbed(party)], ephemeral: true });
  },
});
