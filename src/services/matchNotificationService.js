import { matchStore } from '../storage/matchStore.js';

export async function notifyMatchPlayersOnce(client, match, key, buildMessage) {
  if (!match?.id || !key || match.notifications?.[key]) return false;
  const timestamp = new Date().toISOString();
  const reserved = await matchStore.update(match.id, (current) => {
    if (!current || current.notifications?.[key]) return current;
    current.notifications ??= {};
    current.notifications[key] = { reservedAt: timestamp };
    return current;
  });
  if (!reserved?.notifications?.[key] || reserved.notifications[key].sentAt) return false;
  await Promise.allSettled(reserved.players.map(async (playerId) => {
    const content = typeof buildMessage === 'function' ? buildMessage(playerId) : buildMessage;
    if (!content) return;
    const user = await client.users.fetch(playerId);
    await user.send(content);
  }));
  await matchStore.update(match.id, (current) => {
    current.notifications ??= {};
    current.notifications[key] = { ...(current.notifications[key] ?? {}), sentAt: new Date().toISOString() };
    return current;
  });
  return true;
}
