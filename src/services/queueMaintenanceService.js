import { buildQueueMessage } from '../interactions/queueView.js';
import { queueService } from '../matchmaking/queueService.js';
import { queueStore } from '../storage/queueStore.js';
import { republishQueueMessage } from './queueMessageService.js';
import { configStore } from '../storage/configStore.js';
let timer;

export function isQueueExpired(queue, now, expirationMinutes) {
  const since = Date.parse(queue.lastResetAt ?? queue.createdAt);
  return Number.isFinite(since) && now - since >= expirationMinutes * 60_000;
}

async function updateMessage(client, queue) {
  const channel = await client.channels.fetch(queue.channelId);
  const message = await channel?.messages.fetch(queue.messageId).catch(() => null);
  if (message) await message.edit(buildQueueMessage(queue));
  else await republishQueueMessage(client, queue);
}

export async function resetExpiredQueues(client, now = Date.now(), settings = configStore) {
  const expirationMinutes = (await settings.get()).queueExpirationMinutes ?? 60;
  let reset = 0;
  for (const queue of await queueStore.getAll()) {
    if (!['OPEN', 'READY'].includes(queue.status)) continue;
    if (!isQueueExpired(queue, now, expirationMinutes)) continue;
    const updated = await queueService.reset(queue.id, `AUTO_${expirationMinutes}_MINUTES`);
    await updateMessage(client, updated).catch((error) => console.error(`[Mix Discord] Falha ao atualizar fila expirada: ${error.message}`));
    reset += 1;
  }
  return reset;
}

export function startQueueMaintenance(client) {
  if (timer) clearInterval(timer);
  void resetExpiredQueues(client);
  timer = setInterval(() => void resetExpiredQueues(client), 60_000);
  timer.unref();
}

export async function refreshQueueMessage(client, queue) { await updateMessage(client, queue); }
