import { matchStore } from '../storage/matchStore.js';
import { buildVetoMessage } from '../interactions/vetoView.js';

export async function publishVetoPanel(client, match) {
  if (!match.matchRoomChannelId) throw new Error('A sala da partida não foi criada para o veto.');
  const channel = await client.channels.fetch(match.matchRoomChannelId);
  if (!channel?.isTextBased()) throw new Error('A sala da partida não aceita mensagens.');
  const message = await channel.send(buildVetoMessage(match));
  await matchStore.update(match.id, (current) => ({ ...current, vetoMessageId: message.id }));
  return message;
}
