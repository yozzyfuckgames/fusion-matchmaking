import { preparationService } from '../matches/preparationService.js';
import { seriesService } from '../matches/seriesService.js';
import { mmrService } from './mmrService.js';
import { matchStore } from '../storage/matchStore.js';
import { deleteTeamVoiceChannels, movePlayersToTeamVoice } from './teamVoiceService.js';
import { publishMatchResult, updateLiveMatchPanel } from './matchDiscordService.js';
import { createSubVoiceChannel } from './teamVoiceService.js';
import { adminService } from '../matches/adminService.js';
import { playerStore } from '../storage/playerStore.js';
import { syncMemberLevelRole } from './levelRoleService.js';
import { applyTeamKillPenalties, captureMatchStats } from './matchStatsSnapshotService.js';
import { gameServerService } from './gameServerService.js';
import { cleanupMatchChannels } from './matchCleanupService.js';
import { configStore } from '../storage/configStore.js';
import { punishmentService } from './punishmentService.js';
import { clearMonitorFailure, inspectMatchWatchdog, recordMonitorFailure } from './matchWatchdogService.js';
import { queueService } from '../matchmaking/queueService.js';
import { republishQueueMessage } from './queueMessageService.js';
import { notifyMatchPlayersOnce } from './matchNotificationService.js';

const monitors = new Map();

async function cleanupDiscord(client, match) {
  await cleanupMatchChannels(client, match);
}

export function stopMatchMonitor(matchId) {
  const timer = monitors.get(matchId);
  if (timer) clearInterval(timer);
  monitors.delete(matchId);
}

export function startMatchMonitor(client, matchId, intervalMs = 5000) {
  if (monitors.has(matchId)) return monitors.get(matchId);
  let running = false;
  let failures = 0;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      let match = await matchStore.get(matchId);
      let serverStatus = null;
      if (!match) { stopMatchMonitor(matchId); return; }
      const targetServer = match.server?.serverId ? gameServerService.forServer(match.server.serverId) : gameServerService;
      if (match.state === 'WAITING_PLAYERS' && match.joinDeadlineAt && Date.now() >= Date.parse(match.joinDeadlineAt)) {
        const timeout = (await configStore.get()).waitingPlayersTimeoutMinutes ?? 10;
        match = await preparationService.forceStart(matchId, 'SYSTEM_TIMEOUT');
        if (match.matchRoomChannelId) {
          const room = await client.channels.fetch(match.matchRoomChannelId).catch(() => null);
          await room?.send(`O prazo de ${timeout} minutos terminou. O knife foi iniciado automaticamente com os jogadores presentes, mesmo sem todos usarem .r.`);
        }
      }
      if (match.state === 'WAITING_PLAYERS') match = await preparationService.refreshReadiness(matchId);
      else if (match.state === 'KNIFE') {
        match = await preparationService.refreshKnife(matchId);
        serverStatus = await targetServer.getMatchStatus();
      }
      else if (match.state === 'LIVE' || match.state === 'MAP_FINISHED') ({ match, status: serverStatus } = await seriesService.refresh(matchId));
      if (match.state === 'KNIFE' || match.state === 'LIVE') {
        const guild = await client.guilds.fetch(match.guildId);
        await movePlayersToTeamVoice(guild, match);
        match = await matchStore.get(matchId);
      }
      if (['DISCONNECTED', 'SUB_REQUIRED'].includes(serverStatus?.state)) {
        const snapshot = await targetServer.getMatchStats();
        match = await captureMatchStats(matchId, snapshot, serverStatus.playerName) ?? match;
      }
      if (serverStatus?.state === 'DISCONNECTED') {
        await notifyMatchPlayersOnce(client, match, `disconnect:${serverStatus.playerName}:${serverStatus.revision}`, (playerId) => (
          `⚠️ **${match.id}** foi pausada porque **${serverStatus.playerName}** desconectou.${match.players.includes(playerId) ? ' Aguarde a reconexão ou a abertura de SUB.' : ''}`
        ));
      }
      if (serverStatus?.state === 'SUB_REQUIRED' && !match.subVoiceChannelId) {
        const subSettings = (await configStore.get()).substitution ?? { enabled: true };
        const profiles = await Promise.all(match.players.map(async (playerId) => [playerId, await playerStore.get(playerId)]));
        const missing = profiles.find(([, profile]) => profile?.displayName?.toLocaleLowerCase('pt-BR') === serverStatus.playerName.toLocaleLowerCase('pt-BR'));
        if (missing && subSettings.punishAbandonment !== false && !match.abandonments?.some((entry) => entry.playerId === missing[0])) {
          match.abandonments ??= [];
          match.abandonments.push({ playerId: missing[0], displayName: serverStatus.playerName, detectedAt: new Date().toISOString() });
          const punishment = await punishmentService.applyAbandonment({ discordId: missing[0], matchId });
          match.abandonmentPunishments ??= {};
          match.abandonmentPunishments[missing[0]] = { durationMinutes: punishment.durationMinutes, appliedAt: punishment.appliedAt };
          await matchStore.save(match);
        }
        if (subSettings.enabled) {
          const guild = await client.guilds.fetch(match.guildId);
          await createSubVoiceChannel(guild, match, serverStatus.playerName);
          match = await matchStore.get(matchId);
        }
      }
      if (serverStatus?.state === 'SUB_REQUIRED') {
        await notifyMatchPlayersOnce(client, match, `sub:${serverStatus.playerName}:${serverStatus.revision}`,
          `🔄 **${match.id}** precisa de substituto para **${serverStatus.playerName}**. Consulte a sala da partida no Discord.`);
      }
      if (serverStatus) await updateLiveMatchPanel(client, match, serverStatus);
      else if (match.state === 'WAITING_PLAYERS' && match.readiness) await updateLiveMatchPanel(client, match, match.readiness);
      if (match.state === 'LIVE') {
        const status = await targetServer.getMatchStatus();
        serverStatus ??= status;
        if (status.state === 'IDLE') match = await preparationService.recover(matchId);
      }
      if (serverStatus && ['KNIFE', 'LIVE', 'MAP_FINISHED'].includes(match.state)) {
        const watchdog = await inspectMatchWatchdog(match, serverStatus);
        if (watchdog.action === 'RECOVER') {
          match = await preparationService.recover(matchId);
          const room = match.matchRoomChannelId ? await client.channels.fetch(match.matchRoomChannelId).catch(() => null) : null;
          await room?.send(`⚠️ Partida sem progresso detectado. Recuperação automática ${watchdog.attempt} executada.`);
        } else if (watchdog.action === 'CANCEL') {
          match = await adminService.cancelAdmin({ matchId, adminId: 'SYSTEM_WATCHDOG', reason: `Sem progresso por ${watchdog.staleMinutes} minutos.` });
          const room = match.matchRoomChannelId ? await client.channels.fetch(match.matchRoomChannelId).catch(() => null) : null;
          await room?.send('⛔ A partida travada foi cancelada automaticamente.');
        }
      }
      if (match.state === 'FINISHED') {
        if (!match.mmrAppliedAt) await mmrService.applyResult(matchId);
        match = await applyTeamKillPenalties(matchId) ?? match;
        const guild = await client.guilds.fetch(match.guildId);
        await Promise.allSettled(match.players.map((id) => syncMemberLevelRole(guild, id)));
        await publishMatchResult(client, matchId);
        const changedQueues = await queueService.removePlayersEverywhere(match.players, 'MATCH_FINISHED');
        await Promise.allSettled(changedQueues.map((queue) => republishQueueMessage(client, queue)));
        await cleanupDiscord(client, match);
        stopMatchMonitor(matchId);
      } else if (match.state === 'CANCELLED') {
        const changedQueues = await queueService.removePlayersEverywhere(match.players, 'MATCH_CANCELLED');
        await Promise.allSettled(changedQueues.map((queue) => republishQueueMessage(client, queue)));
        await cleanupDiscord(client, match);
        stopMatchMonitor(matchId);
      }
      match = await clearMonitorFailure(await matchStore.get(matchId));
      failures = 0;
    } catch (error) {
      failures += 1;
      if (failures === 1 || failures % 12 === 0) console.error(`[Mix Discord] Monitor ${matchId}: ${error.message}`);
      const failedMatch = await matchStore.get(matchId).catch(() => null);
      if (failedMatch && !['FINISHED', 'CANCELLED'].includes(failedMatch.state)) {
        const failure = await recordMonitorFailure(failedMatch, error).catch(() => null);
        if (failure?.action === 'ALERT') {
          const room = failedMatch.matchRoomChannelId ? await client.channels.fetch(failedMatch.matchRoomChannelId).catch(() => null) : null;
          await room?.send(`⚠️ O bot perdeu contato com o plugin/RCON (${failure.failure.count} falhas). A partida continua pausada para recuperação automática.`).catch(() => undefined);
        } else if (failure?.action === 'CANCEL') {
          await adminService.cancelAdmin({ matchId, adminId: 'SYSTEM_WATCHDOG', reason: `RCON/plugin indisponível desde ${failure.failure.firstAt}.` }).catch(() => undefined);
        }
      }
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  monitors.set(matchId, timer);
  void tick();
  return timer;
}

export async function resumeMatchMonitors(client) {
  const monitoredStates = new Set(['WAITING_PLAYERS', 'KNIFE', 'LIVE', 'MAP_FINISHED']);
  let resumed = 0;
  for (const matchId of await matchStore.listIds()) {
    const match = await matchStore.get(matchId);
    if (match && monitoredStates.has(match.state)) {
      startMatchMonitor(client, matchId);
      resumed += 1;
    }
  }
  return resumed;
}
