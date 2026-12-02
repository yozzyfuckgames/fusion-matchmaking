import { startQueueCommand } from '../commands/startQueue.js';
import { loginCommand } from '../commands/login.js';
import { diagnosticsCommand } from '../commands/diagnostics.js';
import { changeNameCommand, syncNameCommand } from '../commands/linkSteam.js';
import { partyCommand } from '../commands/party.js';
import { addMapCommand, deletePoolMapCommand, mapsCommand, mapTypeCommand, removeMapCommand } from '../commands/maps.js';
import { historyCommand, leaderboardCommand, mapStatsCommand, profileCommand } from '../commands/stats.js';
import { cancelAdminCommand, cancelCommand, forceStartCommand, reconfigureQueueCommand, removeFromQueueCommand, removeQueueCommand, resetQueueCommand, revertCommand, subCommand } from '../commands/admin.js';
import { configureMixCommand, overtimeCommand, reportCommand, seasonCommand } from '../commands/community.js';
import { resultAdminCommand } from '../commands/resultsAdmin.js';
import { maintenanceCommand, punishmentCommand } from '../commands/moderation.js';
import { rankSystemCommand } from '../commands/rankSystem.js';
import { listRulesCommand } from '../commands/rules.js';
import { helpAdminCommand, helpCommand } from '../commands/help.js';
import { cancelVoteCommand, changeServerIpCommand, competitiveFormatCommand, connectedPlayerLimitCommand, defaultServerPasswordCommand, demoSettingsCommand, economySettingsCommand, exportSettingsCommand, forfeitSettingsCommand, importSettingsCommand, joinTimeoutCommand, mapSettingsCommand, mmrSettingsCommand, pauseSettingsCommand, playerNameSettingsCommand, publicAddressCommand, punishmentSettingsCommand, queueExpirationCommand, queueSizeCommand, rconPasswordCommand, requireVoiceCommand, resetSettingsCommand, seasonSettingsCommand, substitutionSettingsCommand, testServerCommand, viewServerConfigCommand, weaponLimitCommand } from '../commands/serverSettings.js';
import { addServerCommand, editServerCommand, listServersCommand, maintenanceServerCommand, releaseServerCommand, removeServerCommand, serverTypeCommand } from '../commands/serverPool.js';
import { fairPlayCommand, reputationCommand } from '../commands/reputation.js';
import { appealCommand, reportsAdminCommand } from '../commands/reports.js';
import { queueAlertSettingsCommand, statusCommand, watchdogSettingsCommand } from '../commands/operations.js';
import { antiCheatCommand } from '../commands/antiCheat.js';

export const commands = new Map([
  [loginCommand.data.name, loginCommand],
  [diagnosticsCommand.data.name, diagnosticsCommand],
  [startQueueCommand.data.name, startQueueCommand],
  [syncNameCommand.data.name, syncNameCommand],
  [changeNameCommand.data.name, changeNameCommand],
  [partyCommand.data.name, partyCommand],
  [addMapCommand.data.name, addMapCommand],
  [removeMapCommand.data.name, removeMapCommand],
  [deletePoolMapCommand.data.name, deletePoolMapCommand],
  [mapsCommand.data.name, mapsCommand],
  [mapTypeCommand.data.name, mapTypeCommand],
  [profileCommand.data.name, profileCommand],
  [leaderboardCommand.data.name, leaderboardCommand],
  [historyCommand.data.name, historyCommand],
  [mapStatsCommand.data.name, mapStatsCommand],
  [fairPlayCommand.data.name, fairPlayCommand],
  [reputationCommand.data.name, reputationCommand],
  [statusCommand.data.name, statusCommand],
  [subCommand.data.name, subCommand],
  [cancelCommand.data.name, cancelCommand],
  [cancelAdminCommand.data.name, cancelAdminCommand],
  [revertCommand.data.name, revertCommand],
  [forceStartCommand.data.name, forceStartCommand],
  [configureMixCommand.data.name, configureMixCommand],
  [reportCommand.data.name, reportCommand],
  [appealCommand.data.name, appealCommand],
  [reportsAdminCommand.data.name, reportsAdminCommand],
  [seasonCommand.data.name, seasonCommand],
  [resetQueueCommand.data.name, resetQueueCommand],
  [removeFromQueueCommand.data.name, removeFromQueueCommand],
  [removeQueueCommand.data.name, removeQueueCommand],
  [reconfigureQueueCommand.data.name, reconfigureQueueCommand],
  [resultAdminCommand.data.name, resultAdminCommand],
  [overtimeCommand.data.name, overtimeCommand],
  [punishmentCommand.data.name, punishmentCommand],
  [maintenanceCommand.data.name, maintenanceCommand],
  [rankSystemCommand.data.name, rankSystemCommand],
  [listRulesCommand.data.name, listRulesCommand],
  [helpCommand.data.name, helpCommand],
  [helpAdminCommand.data.name, helpAdminCommand],
  [rconPasswordCommand.data.name, rconPasswordCommand],
  [changeServerIpCommand.data.name, changeServerIpCommand],
  [publicAddressCommand.data.name, publicAddressCommand],
  [defaultServerPasswordCommand.data.name, defaultServerPasswordCommand],
  [weaponLimitCommand.data.name, weaponLimitCommand],
  [queueSizeCommand.data.name, queueSizeCommand],
  [joinTimeoutCommand.data.name, joinTimeoutCommand],
  [requireVoiceCommand.data.name, requireVoiceCommand],
  [cancelVoteCommand.data.name, cancelVoteCommand],
  [pauseSettingsCommand.data.name, pauseSettingsCommand],
  [testServerCommand.data.name, testServerCommand],
  [competitiveFormatCommand.data.name, competitiveFormatCommand],
  [economySettingsCommand.data.name, economySettingsCommand],
  [forfeitSettingsCommand.data.name, forfeitSettingsCommand],
  [substitutionSettingsCommand.data.name, substitutionSettingsCommand],
  [queueExpirationCommand.data.name, queueExpirationCommand],
  [demoSettingsCommand.data.name, demoSettingsCommand],
  [mapSettingsCommand.data.name, mapSettingsCommand],
  [mmrSettingsCommand.data.name, mmrSettingsCommand],
  [seasonSettingsCommand.data.name, seasonSettingsCommand],
  [punishmentSettingsCommand.data.name, punishmentSettingsCommand],
  [playerNameSettingsCommand.data.name, playerNameSettingsCommand],
  [connectedPlayerLimitCommand.data.name, connectedPlayerLimitCommand],
  [viewServerConfigCommand.data.name, viewServerConfigCommand],
  [resetSettingsCommand.data.name, resetSettingsCommand],
  [exportSettingsCommand.data.name, exportSettingsCommand],
  [importSettingsCommand.data.name, importSettingsCommand],
  [addServerCommand.data.name, addServerCommand],
  [editServerCommand.data.name, editServerCommand],
  [removeServerCommand.data.name, removeServerCommand],
  [listServersCommand.data.name, listServersCommand],
  [maintenanceServerCommand.data.name, maintenanceServerCommand],
  [serverTypeCommand.data.name, serverTypeCommand],
  [releaseServerCommand.data.name, releaseServerCommand],
  [queueAlertSettingsCommand.data.name, queueAlertSettingsCommand],
  [watchdogSettingsCommand.data.name, watchdogSettingsCommand],
  [antiCheatCommand.data.name, antiCheatCommand],
]);

export async function registerCommands(client) {
  const definitions = [...commands.values()].map((command) => command.data.toJSON());
  await client.application.commands.set(definitions);
  console.log(`[Mix Discord] ${definitions.length} comando(s) Discord registrado(s).`);
}
