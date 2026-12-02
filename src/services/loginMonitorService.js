import { gameServerService } from './gameServerService.js';
import { loginService } from './loginService.js';
import { serverPoolService } from './serverPoolService.js';
import { playerStore } from '../storage/playerStore.js';
import { queueStore } from '../storage/queueStore.js';
import { republishQueueMessage } from './queueMessageService.js';

let timer = null;
let running = false;

export async function synchronizeCompletedLogin(client, result, { players = playerStore, queues = queueStore, republish = republishQueueMessage } = {}) {
  if (!result?.ok || !result.discordId) return null;
  const profile = await players.get(result.discordId);
  if (!profile?.steamId64) throw new Error('O vínculo foi aceito, mas o perfil ainda não contém a SteamID64.');
  if (client) {
    const user = await client.users.fetch(result.discordId).catch(() => null);
    await user?.send('Sua conta Steam foi vinculada com sucesso. Se você estava tentando entrar na fila, clique novamente em **Juntar-se à Fila**; o cadastro já está atualizado.').catch(() => undefined);
    for (const queue of await queues.getAll()) {
      if (['OPEN', 'READY'].includes(queue.status) && queue.players.includes(result.discordId)) {
        await republish(client, queue).catch(() => undefined);
      }
    }
  }
  return profile;
}

export function startLoginMonitor(client = null, intervalMs = 3000) {
  if (typeof client === 'number') {
    intervalMs = client;
    client = null;
  }
  if (timer) return timer;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const servers = await serverPoolService.list();
      for (const entry of servers.filter((server) => server.enabled !== false && !server.maintenance)) {
        const target = gameServerService.forServer(entry.id);
        try {
          const claims = await target.getLoginClaims();
          for (const claim of claims) {
            const result = await loginService.claim(claim);
            await target.completeLoginClaim(claim.claimId, result);
            await synchronizeCompletedLogin(client, result);
          }
        } catch (error) {
          if (!/senha RCON|IP do servidor|ECONNREFUSED|timed out/i.test(error.message)) {
            console.warn(`[Mix Discord] Login no servidor ${entry.id}: ${error.message}`);
          }
        }
      }
    } catch (error) {
      if (!/senha RCON|IP do servidor|ECONNREFUSED|timed out/i.test(error.message)) {
        console.warn(`[Mix Discord] Login no jogo: ${error.message}`);
      }
    } finally {
      running = false;
    }
  };
  timer = setInterval(tick, intervalMs);
  timer.unref();
  void tick();
  return timer;
}
