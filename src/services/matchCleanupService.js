import { matchStore } from '../storage/matchStore.js';
import { queueStore } from '../storage/queueStore.js';
import { deleteTeamVoiceChannels } from './teamVoiceService.js';
import { serverPoolService } from './serverPoolService.js';
import { createQueueService } from '../matchmaking/queueService.js';

const terminalStates = new Set(['FINISHED', 'CANCELLED']);

export async function cancelMatchIfRoomMissing(client, match) {
  if (!match || terminalStates.has(match.state)) return false;
  const room = match.matchRoomChannelId
    ? await client.channels.fetch(match.matchRoomChannelId).catch(() => null)
    : null;
  if (room?.isTextBased()) return false;

  const timestamp = new Date().toISOString();
  const cancelled = await matchStore.update(match.id, (current) => {
    if (!current || terminalStates.has(current.state)) return current;
    current.state = 'CANCELLED';
    current.cancelledAt = timestamp;
    current.updatedAt = timestamp;
    current.audit ??= [];
    current.audit.push({ type: 'MATCH_ROOM_MISSING', timestamp });
    return current;
  });
  if (cancelled) {
    await serverPoolService.releaseMatch(cancelled.id);
    await createQueueService(queueStore).removePlayersEverywhere(cancelled.players, 'MATCH_ROOM_MISSING');
    const guild = await client.guilds.fetch(cancelled.guildId).catch(() => null);
    if (guild) await deleteTeamVoiceChannels(guild, cancelled);
  }
  return true;
}

export async function cleanupOrphanedMatches(client) {
  let cancelled = 0;
  for (const matchId of await matchStore.listIds()) {
    const match = await matchStore.get(matchId);
    if (await cancelMatchIfRoomMissing(client, match)) cancelled += 1;
  }
  return cancelled;
}

export async function cleanupMatchChannels(client, match) {
  if (!match || match.channelsCleanedAt) return match;
  const guild = await client.guilds.fetch(match.guildId).catch(() => null);
  if (guild) await deleteTeamVoiceChannels(guild, match);
  if (match.matchRoomChannelId) {
    const room = await client.channels.fetch(match.matchRoomChannelId).catch(() => null);
    await room?.delete('Partida encerrada ou cancelada').catch(() => undefined);
  }
  return matchStore.update(match.id, (current) => {
    current.channelsCleanedAt = new Date().toISOString();
    return current;
  });
}

export async function cleanupCancelledMatches(client) {
  let cleaned = 0;
  for (const matchId of await matchStore.listIds()) {
    const match = await matchStore.get(matchId);
    if (match?.state !== 'CANCELLED' || match.channelsCleanedAt) continue;
    await cleanupMatchChannels(client, match);
    cleaned += 1;
  }
  return cleaned;
}

export async function reconcileServerReservations() {
  const activeMatchIds = new Set();
  for (const matchId of await matchStore.listIds()) {
    const match = await matchStore.get(matchId);
    if (match && !terminalStates.has(match.state)) activeMatchIds.add(match.id);
  }
  return serverPoolService.reconcile(activeMatchIds);
}
