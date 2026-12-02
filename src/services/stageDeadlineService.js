import { draftService } from '../matches/draftService.js';
import { matchStore } from '../storage/matchStore.js';
import { vetoService } from '../maps/vetoService.js';
import { nextVetoStep } from '../maps/vetoRules.js';
import { buildDraftMessage } from '../interactions/draftView.js';
import { buildVetoMessage } from '../interactions/vetoView.js';
import { preparationService } from '../matches/preparationService.js';
import { connectionCommand, publishMatchReady } from './matchDiscordService.js';
import { startMatchMonitor } from './matchMonitorService.js';
import { gameServerService } from './gameServerService.js';
import { stageDeadline } from '../matches/stageDeadlines.js';
import { matchService } from '../matches/matchService.js';
import { buildCaptainVoteMessage } from '../interactions/captainVoteView.js';
import { buildServerTypeVoteMessage } from '../interactions/serverTypeVoteView.js';
import { createTeamVoiceChannels } from './teamVoiceService.js';

let maintenanceTimer = null;
let running = false;

async function editStoredMessage(client, match, messageId, payload) {
  if (!match.matchRoomChannelId || !messageId) return;
  const channel = await client.channels.fetch(match.matchRoomChannelId).catch(() => null);
  if (!channel?.isTextBased()) return;
  const message = await channel.messages.fetch(messageId).catch(() => null);
  if (message) await message.edit(payload);
}

async function publishPreparedServer(client, match) {
  const prepared = await preparationService.prepare(match.id);
  startMatchMonitor(client, prepared.id);
  await publishMatchReady(client, prepared);
  const address = prepared.server?.publicAddress
    ?? await (prepared.server?.serverId ? gameServerService.forServer(prepared.server.serverId) : gameServerService).publicAddress();
  await Promise.allSettled(prepared.players.map(async (id) => {
    const user = await client.users.fetch(id);
    await user.send(`**${prepared.id}**\nServidor: \`${address}\`\nSenha: \`${prepared.server.password}\`\nMapa: **${prepared.maps[0].displayName}**\n\nCopie no console:\n\`\`\`\n${connectionCommand(prepared.server.password, address)}\n\`\`\``);
  }));
}

async function retryServerPreparation(client, match) {
  if (match.serverRetryAt && Date.now() < Date.parse(match.serverRetryAt)) return;
  try {
    await publishPreparedServer(client, match);
  } catch (error) {
    if (error?.code !== 'NO_SERVER_AVAILABLE') throw error;
    const firstNotice = !match.serverWaitNotifiedAt;
    match.serverRetryAt = new Date(Date.now() + 15_000).toISOString();
    match.serverWaitNotifiedAt ??= new Date().toISOString();
    await matchStore.save(match);
    if (firstNotice && match.matchRoomChannelId) {
      const channel = await client.channels.fetch(match.matchRoomChannelId).catch(() => null);
      await channel?.send('Todos os servidores estão ocupados ou offline. A partida ficou na espera e será preparada automaticamente assim que um servidor estiver livre.');
    }
  }
}

async function ensureDeadline(match, field) {
  if (match[field]) return match;
  match[field] = stageDeadline();
  await matchStore.save(match);
  return match;
}

async function expireCaptainVote(client, match) {
  match = await ensureDeadline(match, 'captainVoteDeadlineAt');
  if (Date.now() < Date.parse(match.captainVoteDeadlineAt)) return;
  const updated = await draftService.finishCaptainVote(match.id, { allowIncomplete: true });
  await editStoredMessage(client, updated, updated.formatVoteMessageId, await buildDraftMessage(updated));
  const channel = updated.matchRoomChannelId
    ? await client.channels.fetch(updated.matchRoomChannelId).catch(() => null)
    : null;
  await channel?.send('O prazo de 30 segundos terminou. Os capitães foram definidos pelos votos recebidos; empates foram resolvidos por MMR.');
}

async function expireServerTypeVote(client, match) {
  match = await ensureDeadline(match, 'serverTypeVoteDeadlineAt');
  if (Date.now() < Date.parse(match.serverTypeVoteDeadlineAt)) return;
  let updated = await matchService.finishServerTypeVote(match.id, { allowIncomplete: true });
  if (updated.players.length > 2) {
    await editStoredMessage(client, updated, updated.formatVoteMessageId, await buildCaptainVoteMessage(updated));
  } else {
    updated = await draftService.selectCaptains(updated.id);
    if (updated.state === 'MAP_VETO') {
      await editStoredMessage(client, updated, updated.formatVoteMessageId, buildServerTypeVoteMessage(updated));
      const guild = await client.guilds.fetch(updated.guildId);
      await createTeamVoiceChannels(guild, updated);
      updated = await vetoService.initialize(updated.id);
      await publishVetoPanel(client, updated);
    } else await editStoredMessage(client, updated, updated.formatVoteMessageId, await buildDraftMessage(updated));
  }
  const channel = updated.matchRoomChannelId ? await client.channels.fetch(updated.matchRoomChannelId).catch(() => null) : null;
  await channel?.send(`O prazo terminou. Tipo escolhido: **${updated.serverType === 'FPS' ? 'FPS' : 'Normal'}**.`);
}

async function expireVetoTurn(client, match) {
  match = await ensureDeadline(match, 'vetoDeadlineAt');
  if (Date.now() < Date.parse(match.vetoDeadlineAt)) return;
  const step = nextVetoStep(match);
  if (!step) return;
  const used = new Set(match.veto.map((entry) => entry.gameMapName));
  const available = match.mapPool.filter((map) => !used.has(map.gameMapName));
  if (!available.length) return;
  const captainId = match.captains[step.captainIndex];
  const updated = await vetoService.act({
    matchId: match.id,
    captainId,
    gameMapName: available[0].gameMapName,
    automatic: true,
  });
  await editStoredMessage(client, updated, updated.vetoMessageId, buildVetoMessage(updated));
  if (updated.state === 'SERVER_PREPARING') await publishPreparedServer(client, updated);
}

async function tick(client) {
  if (running) return;
  running = true;
  try {
    for (const matchId of await matchStore.listIds()) {
      const match = await matchStore.get(matchId);
      try {
        if (match?.state === 'SERVER_TYPE_VOTE') await expireServerTypeVote(client, match);
        else if (match?.state === 'CAPTAIN_SELECTION') await expireCaptainVote(client, match);
        else if (match?.state === 'MAP_VETO') await expireVetoTurn(client, match);
        else if (match?.state === 'SERVER_PREPARING') await retryServerPreparation(client, match);
      } catch (error) {
        console.error(`[Mix Discord] Prazo ${matchId}: ${error.message}`);
      }
    }
  } finally {
    running = false;
  }
}

export function startStageDeadlineMaintenance(client, intervalMs = 1000) {
  if (maintenanceTimer) return maintenanceTimer;
  maintenanceTimer = setInterval(() => void tick(client), intervalMs);
  maintenanceTimer.unref();
  void tick(client);
  return maintenanceTimer;
}

export function stopStageDeadlineMaintenance() {
  if (maintenanceTimer) clearInterval(maintenanceTimer);
  maintenanceTimer = null;
}
