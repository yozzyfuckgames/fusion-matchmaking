import { configStore } from '../storage/configStore.js';
import { queueStore } from '../storage/queueStore.js';

function normalizedThresholds(settings, maximum) {
  return [...new Set((settings?.thresholds ?? [7, 8, 9])
    .map(Number)
    .filter((value) => Number.isInteger(value) && value > 0 && value < maximum))]
    .sort((a, b) => a - b);
}

export async function notifyQueueThreshold(client, queue) {
  const config = await configStore.get();
  const settings = config.queueAlerts ?? { enabled: true, thresholds: [7, 8, 9] };
  if (settings.enabled === false) return null;
  const reached = normalizedThresholds(settings, queue.requiredPlayers)
    .filter((threshold) => threshold <= queue.players.length && !(queue.alertedThresholds ?? []).includes(threshold));
  if (!reached.length) return null;
  const threshold = reached.at(-1);
  const saved = await queueStore.transact((queues) => {
    const current = queues[queue.id];
    if (!current || current.status === 'CLOSED' || current.players.length < threshold) return null;
    current.alertedThresholds ??= [];
    if (current.alertedThresholds.includes(threshold)) return null;
    current.alertedThresholds.push(threshold);
    current.updatedAt = new Date().toISOString();
    return structuredClone(current);
  });
  if (!saved) return null;
  const channel = await client.channels.fetch(saved.channelId).catch(() => null);
  if (!channel?.isTextBased()) return saved;
  const mention = settings.roleId ? `<@&${settings.roleId}> ` : '';
  await channel.send({
    content: `${mention}A fila **${saved.name}** chegou a **${saved.players.length}/${saved.requiredPlayers}**. Faltam **${saved.requiredPlayers - saved.players.length}** jogador(es)!`,
    allowedMentions: { roles: settings.roleId ? [settings.roleId] : [] },
  });
  return saved;
}

export { normalizedThresholds };
