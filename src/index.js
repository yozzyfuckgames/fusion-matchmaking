import 'dotenv/config';

import { pathToFileURL } from 'node:url';

import { Client, Events, GatewayIntentBits } from 'discord.js';

import { registerCommands } from './services/commandRegistry.js';
import { configStore } from './storage/configStore.js';
import { handleInteraction } from './events/interactionCreate.js';
import { resumeMatchMonitors } from './services/matchMonitorService.js';
import { startQueueMaintenance } from './services/queueMaintenanceService.js';
import { handleAutomaticSubVoice } from './services/automaticSubService.js';
import { handleQueueChannelMessage, restoreQueueMessages } from './services/queueMessageService.js';
import { handleMatchRoomMessage, restoreMatchResultPanels } from './services/matchPredictionService.js';
import { cleanupCancelledMatches, cleanupOrphanedMatches, reconcileServerReservations } from './services/matchCleanupService.js';
import { initializeMissingPlacements } from './services/placementService.js';
import { configurePlayerNamePolicy } from './utils/playerName.js';
import { startStageDeadlineMaintenance } from './services/stageDeadlineService.js';
import { startLoginMonitor } from './services/loginMonitorService.js';
import { startAntiCheatWebhookMonitor } from './services/antiCheatWebhookService.js';
import { reconcileActiveMatches } from './services/matchReconciliationService.js';

export function createDiscordClient() {
  return new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessages],
  });
}

export async function validateBase() {
  const config = await configStore.get();
  configurePlayerNamePolicy(config.playerNamePolicy);

  if (![2, 4, 6, 8, 10].includes(config.queueSize)) {
    throw new Error('data/config.json: queueSize deve representar 1v1, 2v2, 3v3, 4v4 ou 5v5.');
  }

  console.log(`[Mix Discord] Base validada. Tamanho configurado da fila: ${config.queueSize}.`);
}

export async function startBot() {
  await validateBase();

  const token = process.env.DISCORD_TOKEN?.trim();
  if (!token) {
    console.log('[Mix Discord] DISCORD_TOKEN não configurado; conexão com o Discord não iniciada.');
    return null;
  }

  const client = createDiscordClient();
  client.on(Events.Error, (error) => console.error('[Mix Discord] Erro do cliente Discord:', error));
  client.once(Events.ClientReady, async () => {
    const safeStartupStep = async (label, operation, fallback = 0) => {
      try { return await operation(); }
      catch (error) {
        console.warn(`[Mix Discord] Inicialização parcial (${label}): ${error.message}`);
        return fallback;
      }
    };
    const placementsInitialized = await safeStartupStep('placements', initializeMissingPlacements);
    await registerCommands(client);
    const orphanedMatches = await safeStartupStep('partidas sem sala', () => cleanupOrphanedMatches(client));
    const releasedServers = await safeStartupStep('reservas de servidores', reconcileServerReservations, []);
    const reconciled = await safeStartupStep('estado das partidas', reconcileActiveMatches, { checked: 0, synchronized: 0, recovered: 0, failed: 0 });
    const resumed = await safeStartupStep('monitores', () => resumeMatchMonitors(client));
    const restoredQueues = await safeStartupStep('filas antigas', () => restoreQueueMessages(client));
    const restoredMatches = await safeStartupStep('painéis antigos', () => restoreMatchResultPanels(client));
    const cleanedMatches = await safeStartupStep('salas canceladas', () => cleanupCancelledMatches(client));
    startQueueMaintenance(client);
    startStageDeadlineMaintenance(client);
    startLoginMonitor(client);
    startAntiCheatWebhookMonitor();
    console.log(`[Mix Discord] Conectado como ${client.user.tag}. Placements inicializadas: ${placementsInitialized}. Partidas órfãs canceladas: ${orphanedMatches}. Reservas antigas liberadas: ${releasedServers.length}. Partidas reconciliadas: ${reconciled.synchronized}; recuperadas: ${reconciled.recovered}; falhas: ${reconciled.failed}. Monitores retomados: ${resumed}. Filas republicadas: ${restoredQueues}. Painéis de partida: ${restoredMatches}. Salas canceladas removidas: ${cleanedMatches}.`);
  });

  client.on('interactionCreate', handleInteraction);
  client.on(Events.VoiceStateUpdate, (oldState, newState) => void handleAutomaticSubVoice(oldState, newState).catch((error) => console.error(`[Mix Discord] SUB automático: ${error.message}`)));
  client.on(Events.MessageCreate, (message) => void Promise.all([
    handleQueueChannelMessage(message), handleMatchRoomMessage(message),
  ]).catch((error) => console.error(`[Mix Discord] Painel fixo: ${error.message}`)));

  await client.login(token);
  return client;
}

const isMainModule = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  const validateOnly = process.argv.includes('--validate');

  try {
    if (validateOnly) {
      await validateBase();
    } else {
      await startBot();
    }
  } catch (error) {
    console.error('[Mix Discord] Falha ao iniciar:', error.message);
    process.exitCode = 1;
  }
}
