import { randomUUID } from 'node:crypto';
import { logStore } from '../storage/logStore.js';
import { EmbedBuilder } from 'discord.js';
import { configStore } from '../storage/configStore.js';

export function createAuditLogService(repository = logStore, now = () => new Date()) {
  return Object.freeze({
    async record(type, details = {}) {
      const event = { id: `LOG-${randomUUID()}`, type, ...details, timestamp: now().toISOString() };
      await repository.save(event);
      return event;
    },
    async publish(client, event) {
      const channelId = (await configStore.get()).auditChannelId;
      if (!channelId || !client) return false;
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (!channel?.isTextBased()) return false;
      const details = Object.entries(event).filter(([key]) => !['id', 'type', 'timestamp', 'guildId'].includes(key) && event[key] != null)
        .map(([key, value]) => `**${key}:** ${String(value).slice(0, 500)}`).join('\n') || 'Sem detalhes.';
      await channel.send({ embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle(`Auditoria · ${event.type}`).setDescription(details.slice(0, 4000)).setTimestamp(new Date(event.timestamp))] });
      return true;
    },
  });
}

export const auditLogService = createAuditLogService();
