import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } from 'discord.js';

export function buildPartyQueueChoice(queueId, parties) {
  const components = [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`queuejoin:solo:${queueId}`).setLabel('ENTRAR SOZINHO').setStyle(ButtonStyle.Primary),
  )];
  if (parties.length) components.push(new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder().setCustomId(`queueparty:select:${queueId}`).setPlaceholder('ENTRAR COM PARTY')
      .addOptions(parties.slice(0, 25).map((party) => ({ label: party.name, description: `${party.members.length} membro(s)`, value: party.id }))),
  ));
  return { content: 'Escolha como deseja entrar nesta fila:', components, ephemeral: true };
}
