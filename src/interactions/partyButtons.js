import { partyService } from '../parties/partyService.js';

export async function handlePartyButton(interaction) {
  const [, action, partyId] = interaction.customId.split(':');
  const accept = action === 'accept';
  const party = await partyService.respondInvite({ partyId, userId: interaction.user.id, accept });
  await interaction.update({
    content: accept ? `Você entrou na party **${party.name}**.` : `Convite para **${party.name}** recusado.`,
    embeds: [],
    components: [],
  });
}
