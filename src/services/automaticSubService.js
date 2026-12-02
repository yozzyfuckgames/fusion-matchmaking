import { adminService } from '../matches/adminService.js';
import { matchStore } from '../storage/matchStore.js';
import { playerStore } from '../storage/playerStore.js';
import { playerNameKey } from '../utils/playerName.js';

export async function handleAutomaticSubVoice(oldState, newState) {
  if (!newState.channelId || newState.member?.user.bot) return;
  for (const matchId of await matchStore.listIds()) {
    const match = await matchStore.get(matchId);
    if (!match || match.subVoiceChannelId !== newState.channelId || match.state !== 'LIVE') continue;
    if (match.players.includes(newState.id)) { await newState.disconnect('Jogadores da partida não podem ocupar a vaga de SUB.').catch(() => undefined); return; }
    const substitute = await playerStore.get(newState.id);
    if (!substitute?.displayName) { await newState.disconnect('Registre seu nome antes de ser SUB.').catch(() => undefined); return; }
    const profiles = await playerStore.getAll();
    const missing = profiles.find((player) => match.players.includes(player.discordId) && playerNameKey(player.displayName) === playerNameKey(match.subRequest.missingName));
    if (!missing) return;
    const team = match.teams.team1.includes(missing.discordId) ? 'team1' : 'team2';
    await adminService.substitute({ matchId, oldPlayerId: missing.discordId, newPlayerId: newState.id, adminId: 'AUTO_SUB' });
    const updated = await matchStore.get(matchId);
    delete updated.subVoiceChannelId; updated.subRequest = { ...updated.subRequest, substituteId: newState.id, completedAt: new Date().toISOString() };
    await matchStore.save(updated);
    const destination = await newState.guild.channels.fetch(updated.voiceChannels?.[team]).catch(() => null);
    if (destination) {
      await destination.permissionOverwrites.edit(newState.id, { ViewChannel: true, Connect: true });
      await destination.permissionOverwrites.delete(missing.discordId).catch(() => undefined);
      await newState.setChannel(destination, 'Substituição automática MIX');
    }
    const subChannel = await newState.guild.channels.fetch(newState.channelId).catch(() => null);
    await subChannel?.delete('Substituto encontrado');
    return;
  }
}
