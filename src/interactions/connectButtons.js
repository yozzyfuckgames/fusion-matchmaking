import { MessageFlags } from 'discord.js';
import { matchStore } from '../storage/matchStore.js';
import { gameServerService } from '../services/gameServerService.js';
import { connectionCommand } from '../services/matchDiscordService.js';

export async function handleConnectButton(interaction) {
  const [, , matchId] = interaction.customId.split(':');
  const match = await matchStore.get(matchId);
  if (!match?.players?.includes(interaction.user.id)) throw new Error('Você não pertence a esta partida.');
  if (!match.server?.password) throw new Error('O servidor desta partida ainda não está liberado.');
  const target = match.server.serverId ? gameServerService.forServer(match.server.serverId) : gameServerService;
  const address = match.server.publicAddress ?? await target.publicAddress();
  await interaction.reply({
    content: `Copie e cole no console do CS:GO:\n\`\`\`\n${connectionCommand(match.server.password, address)}\n\`\`\``,
    flags: MessageFlags.Ephemeral,
  });
}
