export const defaultConfig = Object.freeze({
  queueSize: 10,
  queueAlerts: { enabled: true, thresholds: [7, 8, 9], roleId: null },
  matchWatchdog: { enabled: true, staleMinutes: 10, cancelMinutes: 25, maxRecoveryAttempts: 2, rconAlertFailures: 3, cancelOnConnectionFailure: true },
  requireVoiceChannel: true,
  formatMultipliers: { MD1: 1 },
  formatVoteTieBreakOrder: ['MD1'],
  cancelVoteThreshold: 0.6,
  weaponLimits: { awp: 3 },
  pause: { votesRequired: 3, pausesPerTeam: 3, durationSeconds: 30, reconnectSeconds: 300 },
  competitiveFormat: 'MR16',
  economy: { startMoney: 800, freezeTime: 15, roundTime: 1.75, buyTime: 0.25, c4Timer: 40, friendlyFire: true },
  queueExpirationMinutes: 60,
  substitution: { enabled: true, delayMinutes: 5, punishAbandonment: true },
  forfeit: { fullTeamVotes: 5, shortTeamVotes: 4, minimumRound: 0 },
  demo: { enabled: true, prefix: 'MIX', directory: '' },
  mapVeto: { banFirst: true, poolLimit: 0 },
  mmr: { kFactor: 50, minElo: 100, initialPlacementMaxElo: 1250 },
  seasonSettings: { placementMatches: 10, topCompressionPercent: 60 },
  punishments: {
    generalMinutes: [10, 30, 120, 1440, 10080],
    teamKillMinutes: [30, 60, 1440, 10080],
    abandonmentMinutes: [30, 60, 1440, 10080],
  },
  playerNamePolicy: { minLength: 1, maxBytes: 31, caseSensitive: false, pattern: null },
  maxConnectedPlayers: 10,
  overtime: { enabled: true, roundsPerSide: 3, startMoney: 10000 },
  waitingPlayersTimeoutMinutes: 10,
  maintenance: { enabled: false, reason: null },
  matchSequence: 0,
  reportSequence: 0,
  gameServer: { type: 'NORMAL', port: 27015 },
  gameServers: [],
  serverReservations: {},
});

export function mergeConfigDefaults(value, defaults = defaultConfig) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return structuredClone(defaults);
  const result = structuredClone(value);
  for (const [key, fallback] of Object.entries(defaults)) {
    if (result[key] === undefined) result[key] = structuredClone(fallback);
    else if (fallback && typeof fallback === 'object' && !Array.isArray(fallback)
      && result[key] && typeof result[key] === 'object' && !Array.isArray(result[key])) {
      result[key] = mergeConfigDefaults(result[key], fallback);
    }
  }
  return result;
}
