import { matchStore } from '../storage/matchStore.js';

const operations = new Map();

function serialize(matchId, operation) {
  const previous = operations.get(matchId) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(operation);
  operations.set(matchId, current);
  return current.finally(() => { if (operations.get(matchId) === current) operations.delete(matchId); });
}

export async function republishPredictionPanel(client, matchId) {
  return serialize(matchId, async () => {
    const match = await matchStore.get(matchId);
    if (!match?.matchRoomChannelId) return null;
    const channel = await client.channels.fetch(match.matchRoomChannelId).catch(() => null);
    if (!channel?.isTextBased()) return null;
    if (match.predictionMessageId) {
      const old = await channel.messages.fetch(match.predictionMessageId).catch(() => null);
      await old?.delete().catch(() => undefined);
      await matchStore.update(matchId, (current) => {
        delete current.predictionMessageId;
        delete current.winnerPredictions;
        return current;
      });
    }
    return null;
  });
}

export async function restoreMatchResultPanels(client) {
  let restored = 0;
  for (const matchId of await matchStore.listIds()) {
    const match = await matchStore.get(matchId);
    if (!match?.matchRoomChannelId || ['CANCELLED'].includes(match.state)) continue;
    await republishPredictionPanel(client, matchId);
    restored += 1;
  }
  return restored;
}

export async function handleMatchRoomMessage(message) {
  if (!message.guildId || message.author?.bot || message.webhookId) return;
  for (const matchId of (await matchStore.listIds()).reverse()) {
    const match = await matchStore.get(matchId);
    if (match?.matchRoomChannelId !== message.channelId) continue;
    await republishPredictionPanel(message.client, matchId);
    return;
  }
}
