import { vetoService } from '../maps/vetoService.js';
import { buildVetoMessage } from './vetoView.js';
import { preparationService } from '../matches/preparationService.js';
import { startMatchMonitor } from '../services/matchMonitorService.js';
import { connectionCommand, publishMatchReady } from '../services/matchDiscordService.js';
import { gameServerService } from '../services/gameServerService.js';
import { matchStore } from '../storage/matchStore.js';

export async function handleVetoSelect(interaction) {
  await interaction.deferUpdate();
  const [, , matchId] = interaction.customId.split(':');
  let match = await vetoService.act({ matchId, captainId: interaction.user.id, gameMapName: interaction.values[0] });
  await interaction.editReply(buildVetoMessage(match));
  if (match.state === 'SERVER_PREPARING') {
    try {
      match = await preparationService.prepare(match.id);
    } catch (error) {
      if (error?.code !== 'NO_SERVER_AVAILABLE') throw error;
      match.serverRetryAt = new Date(Date.now() + 15_000).toISOString();
      match.serverWaitNotifiedAt = new Date().toISOString();
      await matchStore.save(match);
      const channel = match.matchRoomChannelId
        ? await interaction.client.channels.fetch(match.matchRoomChannelId).catch(() => null)
        : null;
      await channel?.send('Todos os servidores estão ocupados ou offline. A partida ficou na espera e será preparada automaticamente assim que um servidor estiver livre.');
      return;
    }
    startMatchMonitor(interaction.client, match.id);
    await publishMatchReady(interaction.client, match);
    const address = match.server?.publicAddress
      ?? await (match.server?.serverId ? gameServerService.forServer(match.server.serverId) : gameServerService).publicAddress();
    await Promise.allSettled(match.players.map(async (id) => {
      const user = await interaction.client.users.fetch(id);
      await user.send(`**${match.id}**\nServidor: \`${address}\`\nSenha: \`${match.server.password}\`\nMapa: **${match.maps[0].displayName}**\n\nCopie no console:\n\`\`\`\n${connectionCommand(match.server.password, address)}\n\`\`\``);
    }));
  }
}
