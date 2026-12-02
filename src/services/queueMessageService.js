import { buildQueueMessage } from '../interactions/queueView.js';
import { queueService } from '../matchmaking/queueService.js';
import { queueStore } from '../storage/queueStore.js';
import { configStore } from '../storage/configStore.js';
import { matchStore } from '../storage/matchStore.js';
import { publishFormatVotePanel } from './matchDiscordService.js';

const operations = new Map();

function serialize(queueId, operation) {
  const previous = operations.get(queueId) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(operation);
  operations.set(queueId, current);
  return current.finally(() => { if (operations.get(queueId) === current) operations.delete(queueId); });
}

export async function republishQueueMessage(client, queue) {
  return serialize(queue.id, async () => {
    const current = await queueStore.get(queue.id);
    if (!current || !['OPEN', 'READY'].includes(current.status)) return current;
    const channel = await client.channels.fetch(current.channelId).catch(() => null);
    if (!channel) {
      await queueService.remove(current.id);
      return null;
    }
    if (!channel?.isTextBased()) throw new Error('O canal oficial da fila não aceita mensagens.');
    if (current.messageId) {
      const oldMessage = await channel.messages.fetch(current.messageId).catch(() => null);
      await oldMessage?.delete().catch(() => undefined);
    }
    const message = await channel.send(buildQueueMessage(current));
    return queueService.setMessageId(current.id, message.id);
  });
}

export async function restoreQueueMessages(client) {
  let restored = 0;
  for (let queue of await queueStore.getAll()) {
    const channel = await client.channels.fetch(queue.channelId).catch(() => null);
    if (!channel) {
      await queueService.remove(queue.id);
      continue;
    }
    if (queue.status === 'LOCKED' && queue.matchId) {
      const linkedMatch = await matchStore.get(queue.matchId);
      if (!linkedMatch || ['FINISHED', 'CANCELLED'].includes(linkedMatch.state)) {
        queue = await queueService.openNextMatch(queue.id);
      }
    } else if (queue.status === 'LOCKED' && !queue.matchId) {
      queue = await queueService.openNextMatch(queue.id);
    }
    if (['OPEN', 'READY'].includes(queue.status)) {
      await republishQueueMessage(client, queue);
    } else if (queue.status === 'LOCKED' && queue.matchId && queue.messageId) {
      const match = await matchStore.get(queue.matchId);
      const message = await channel?.messages.fetch(queue.messageId).catch(() => null);
      if (match?.matchRoomChannelId && !match.formatVoteMessageId) await publishFormatVotePanel(client, match);
      await message?.delete().catch(() => undefined);
    } else continue;
    restored += 1;
  }
  return restored;
}

export async function handleQueueChannelMessage(message) {
  if (!message.guildId || message.author?.bot || message.webhookId) return;
  const config = await configStore.get();
  if (!config.queueTextChannelId || message.channelId !== config.queueTextChannelId) return;
  const queue = await queueStore.get(`QUEUE-${config.queueTextChannelId}`);
  if (!queue || !['OPEN', 'READY'].includes(queue.status)) return;
  await republishQueueMessage(message.client, queue);
}
