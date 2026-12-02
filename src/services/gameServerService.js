import { executeRconCommand } from './rconClient.js';
import { normalizePlayerName } from '../utils/playerName.js';
import { setTimeout as delay } from 'node:timers/promises';
import { AsyncLocalStorage } from 'node:async_hooks';
import { configStore } from '../storage/configStore.js';

const PONG_MARKER = 'MIX_DISCORD_PONG';
const mapNamePattern = /^[a-z0-9_]+$/;
const matchIdPattern = /^MATCH-\d{6}$/;
const serverPasswordPattern = /^[A-Za-z0-9_-]{8,32}$/;
const serverContext = new AsyncLocalStorage();

async function getSelectedSavedServer() {
  const config = await configStore.get();
  const serverId = serverContext.getStore();
  if (serverId && serverId !== 'primary') {
    const selected = (config.gameServers ?? []).find((server) => server.id === serverId);
    if (!selected) throw new Error(`Servidor ${serverId} não está mais cadastrado.`);
    return { saved: selected, pooled: true };
  }
  return { saved: config.gameServer ?? {}, pooled: false };
}

function bindToServer(service, serverId) {
  let proxy;
  proxy = new Proxy(service, {
    get(target, property) {
      const value = Reflect.get(target, property, proxy);
      if (typeof value !== 'function' || property === 'forServer') return value;
      return (...args) => serverContext.run(serverId, () => value.apply(proxy, args));
    },
  });
  return proxy;
}

function environmentOverridesSavedConfig() {
  return /^(1|true|yes|sim)$/i.test(process.env.CSGO_ENV_OVERRIDE?.trim() ?? '');
}

function assertSafePlayerName(name) {
  return normalizePlayerName(name);
}

async function getRconConfiguration() {
  const { saved, pooled } = await getSelectedSavedServer();
  const envHost = process.env.CSGO_SERVER_HOST?.trim() || process.env.CSS_SERVER_HOST?.trim();
  const envPassword = process.env.CSGO_RCON_PASSWORD || process.env.CSS_RCON_PASSWORD || '';
  const envPort = process.env.CSGO_SERVER_PORT ?? process.env.CSS_SERVER_PORT;
  const preferEnvironment = !pooled && environmentOverridesSavedConfig();
  const host = preferEnvironment ? (envHost || saved.host?.trim()) : (saved.host?.trim() || envHost);
  const password = preferEnvironment ? (envPassword || saved.rconPassword || '') : (saved.rconPassword || envPassword);
  const port = Number.parseInt(String(preferEnvironment ? (envPort ?? saved.port ?? '27015') : (saved.port ?? envPort ?? '27015')), 10);

  if (!host) {
    throw new Error('O IP do servidor não foi configurado. Use /mudarip.');
  }

  if (!password) {
    throw new Error('A senha RCON não foi configurada. Use /senharcon.');
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('CSGO_SERVER_PORT deve ser uma porta válida.');
  }

  return { host, port, password };
}

async function getDefaultServerPassword() {
  const { saved, pooled } = await getSelectedSavedServer();
  const envPassword = process.env.CSGO_DEFAULT_SERVER_PASSWORD?.trim() || process.env.CSS_DEFAULT_SERVER_PASSWORD?.trim();
  const password = !pooled && environmentOverridesSavedConfig()
    ? (envPassword || saved.defaultPassword?.trim() || '')
    : (saved.defaultPassword?.trim() || envPassword || '');
  if (!serverPasswordPattern.test(password)) {
    throw new Error('A senha padrão do servidor deve ter 8 a 32 caracteres seguros. Use /senhaservidor.');
  }
  return password;
}

async function execute(command) {
  return executeRconCommand({
    ...await getRconConfiguration(),
    command,
  });
}

export const gameServerService = {
  forServer(serverId = 'primary') {
    if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(serverId)) throw new TypeError('Identificador de servidor inválido.');
    return bindToServer(this, serverId);
  },
  async doctor() {
    const response = await execute('sm_match_doctor');
    if (!response.includes('MIX_DISCORD_DOCTOR_END')) throw new Error('O plugin não concluiu o diagnóstico.');
    const version = response.match(/MIX_DISCORD_DOCTOR VERSION ([^\s]+)/)?.[1] ?? 'desconhecida';
    const map = response.match(/MIX_DISCORD_DOCTOR MAP ([^\s]+) ([01])/) ?? [];
    const match = response.match(/MIX_DISCORD_DOCTOR MATCH ([01]) ([^\s]+) (\d+) (\d+) (\d+)/) ?? [];
    const players = response.match(/MIX_DISCORD_DOCTOR PLAYERS (\d+) (\d+) (\d+)/) ?? [];
    const services = response.match(/MIX_DISCORD_DOCTOR SERVICES ([01]) ([01]) ([01])/) ?? [];
    const state = response.match(/MIX_DISCORD_DOCTOR STATE ([01]) ([01]) ([01]) ([01]) ([01])/) ?? [];
    return {
      version, map: map[1] ?? 'desconhecido', mapValid: map[2] === '1', matchPrepared: match[1] === '1', matchId: match[2] ?? 'NONE',
      team1Score: Number(match[3] ?? 0), team2Score: Number(match[4] ?? 0), revision: Number(match[5] ?? 0),
      activePlayers: Number(players[1] ?? 0), expectedPlayers: Number(players[2] ?? 0), linkedPlayers: Number(players[3] ?? 0),
      sourceTv: services[1] === '1', passwordConfigured: services[2] === '1', demoEnabled: services[3] === '1',
      knife: state[1] === '1', sideChoice: state[2] === '1', live: state[3] === '1', paused: state[4] === '1', subRequired: state[5] === '1',
    };
  },

  async getLoginClaims() {
    const response = await execute('sm_match_login_claims');
    const claims = [];
    const pattern = /MIX_DISCORD_LOGIN_CLAIM (\d+) (\d{6}) (\d{17}) "([^"]*)"/g;
    for (const match of response.matchAll(pattern)) claims.push({ claimId: match[1], code: match[2], steamId64: match[3], gameName: match[4] });
    return claims;
  },

  async completeLoginClaim(claimId, result) {
    if (!/^\d+$/.test(String(claimId))) throw new TypeError('Identificador de login inválido.');
    const reason = String(result.reason ?? 'Login recusado').replace(/["\r\n]/g, '').slice(0, 96);
    const command = result.ok
      ? `sm_match_login_result ${claimId} 1 ${result.discordId}`
      : `sm_match_login_result ${claimId} 0 "${reason}"`;
    const response = await execute(command);
    return { ok: response.includes('MIX_DISCORD_LOGIN_RESULT_OK') };
  },

  async publicAddress() {
    const { saved, pooled } = await getSelectedSavedServer();
    const envAddress = process.env.CSGO_PUBLIC_ADDRESS?.trim() || process.env.CSS_PUBLIC_ADDRESS?.trim();
    if (!pooled && environmentOverridesSavedConfig() && envAddress) return envAddress;
    if (saved.publicAddress?.trim()) return saved.publicAddress.trim();
    if (envAddress) return envAddress;
    const { host, port } = await getRconConfiguration();
    return `${host.includes(':') ? `[${host}]` : host}:${port}`;
  },

  async ping() {
    const response = await execute('sm_match_ping');

    if (!response.includes(PONG_MARKER)) {
      throw new Error('O servidor respondeu, mas o plugin não retornou MIX_DISCORD_PONG.');
    }

    return {
      ok: true,
      response: PONG_MARKER,
    };
  },

  async pollAntiCheatEvidence(afterSequence = 0) {
    const sequence = Number(afterSequence);
    if (!Number.isInteger(sequence) || sequence < 0) throw new TypeError('Cursor do anticheat inválido.');
    const response = await execute(`sm_fusionac_poll ${sequence}`);
    if (!response.includes('FUSIONAC_POLL_END|')) return { available: false, events: [], latestSequence: sequence, health: null };
    const events = [];
    for (const line of response.split(/\r?\n/)) {
      if (!line.startsWith('FUSIONAC_EVENT|')) continue;
      const fields = line.slice('FUSIONAC_EVENT|'.length).split('|');
      if (fields.length < 12) continue;
      const modernV3 = fields.length >= 21 && ['ACCUSATION', 'BAN'].includes(fields[2]);
      const modern = fields.length >= 17 && ['ACCUSATION', 'BAN'].includes(fields[2]);
      const [rawSequence, rawTimestamp] = fields;
      let eventType; let module; let detector; let steamId; let steamId64; let playerName; let gameMapName;
      let rawTick; let rawTickStart; let rawTickEnd; let position; let angles; let weapon; let banApplied; let banMinutes; let banBackend; let detail; let matchId; let demoFile;
      if (modernV3) {
        [, , eventType, module, detector, steamId, steamId64, playerName, gameMapName, matchId, demoFile, rawTick, rawTickStart, rawTickEnd, position, angles, weapon] = fields;
        banApplied = fields[17] === '1';
        banMinutes = Number(fields[18]);
        banBackend = fields[19] === 'none' ? null : fields[19];
        detail = fields.slice(20).join('|');
      } else if (modern) {
        [, , eventType, module, detector, steamId, steamId64, playerName, gameMapName, rawTick, position, angles, weapon] = fields;
        banApplied = fields[13] === '1';
        banMinutes = Number(fields[14]);
        banBackend = fields[15] === 'none' ? null : fields[15];
        detail = fields.slice(16).join('|');
      } else {
        [, , detector, steamId, steamId64, playerName, gameMapName, rawTick, position, angles, weapon] = fields;
        eventType = 'ACCUSATION'; module = 'FUSIONAC'; banApplied = false; banMinutes = null; banBackend = null;
        detail = fields.slice(11).join('|'); matchId = null; demoFile = null;
      }
      const eventSequence = Number(rawSequence); const timestamp = Number(rawTimestamp); const demoTick = Number(rawTick);
      if (![eventSequence, timestamp, demoTick].every(Number.isFinite)) continue;
      const tickStart = Number(rawTickStart); const tickEnd = Number(rawTickEnd);
      events.push({ sequence: eventSequence, timestamp, eventType, module, detector, steamId, steamId64, playerName, gameMapName, matchId: matchId === 'NONE' ? null : matchId, demoFile: demoFile === 'NONE' ? null : demoFile, demoTick, tickStart: Number.isFinite(tickStart) ? tickStart : demoTick, tickEnd: Number.isFinite(tickEnd) ? tickEnd : demoTick, position, angles, weapon, banApplied, banMinutes, banBackend, detail });
    }
    const end = response.match(/FUSIONAC_POLL_END\|(\d+)\|(\d+)/);
    const healthMatch = response.match(/FUSIONAC_HEALTH\|([^|\r\n]+)\|(\d)\|(\d)\|(\d)\|(\d)\|(\d)\|(\d)\|(\d)\|(\d)\|(\d)/);
    const health = healthMatch ? {
      version: healthMatch[1], enabled: healthMatch[2] === '1' && healthMatch[3] === '1', lilacEnabled: healthMatch[2] === '1', cowEnabled: healthMatch[3] === '1', action: Number(healthMatch[4]),
      detectors: { triggerbot: healthMatch[5] === '1', silentStrafe: healthMatch[6] === '1', autoShoot: healthMatch[7] === '1', perfectStrafe: healthMatch[8] === '1', ahkStrafe: healthMatch[9] === '1', instantDefuse: healthMatch[10] === '1' },
    } : null;
    return { available: true, events, latestSequence: Number(end?.[1] ?? sequence), health };
  },

  async preflight() {
    const response = await execute('sm_match_preflight');
    const ok = response.match(/MIX_DISCORD_PREFLIGHT_OK (MATCH-\d{6})/);
    if (ok) return { ok: true, matchId: ok[1], failures: [] };
    const failed = response.match(/MIX_DISCORD_PREFLIGHT_FAILED (.*)/);
    return { ok: false, failures: failed?.[1]?.trim().split(',').filter(Boolean) ?? ['RESPOSTA_INVALIDA'] };
  },

  async getMatchStats() {
    const response = await execute('sm_match_stats');
    const rounds = Number(response.match(/MIX_DISCORD_STATS_ROUNDS (\d+)/)?.[1] ?? 0);
    const players = [];
    const keys = ['kills', 'deaths', 'damage', 'headshots', 'teamKills', 'assists', 'utilityDamage', 'entryKills', 'entryDeaths', 'plants', 'defuses', 'flashAssists', 'trades', 'clutches', 'roundsPlayed'];
    const v2 = /MIX_DISCORD_STATS_PLAYER_V2 "([^"]+)" (\d{17}|0) ([\d ]+)/g;
    for (const match of response.matchAll(v2)) {
      const values = match[3].trim().split(/\s+/).map(Number);
      players.push({ displayName: match[1], steamId64: match[2] === '0' ? null : match[2], ...Object.fromEntries(keys.map((key, index) => [key, values[index] ?? 0])), rounds });
    }
    if (!players.length) {
      const legacy = /MIX_DISCORD_STATS_PLAYER "([^"]+)" ([\d ]+)/g;
      for (const match of response.matchAll(legacy)) {
        const values = match[2].trim().split(/\s+/).map(Number);
        players.push({ displayName: match[1], ...Object.fromEntries(keys.map((key, index) => [key, values[index] ?? 0])), rounds, roundsPlayed: values[14] ?? rounds });
      }
    }
    return { rounds, players };
  },

  async validateMap(gameMapName) {
    const map = gameMapName?.trim().toLowerCase();
    if (!mapNamePattern.test(map)) throw new TypeError('Nome real de mapa inválido.');
    const response = await execute(`sm_match_map_check ${map}`);
    if (response.includes(`MIX_DISCORD_MAP_OK ${map}`)) return true;
    if (response.includes(`MIX_DISCORD_MAP_NOT_FOUND ${map}`)) return false;
    throw new Error('Resposta inesperada ao validar mapa no plugin.');
  },

  async currentMap() {
    const response = await execute('sm_match_current_map');
    const current = response.match(/MIX_DISCORD_CURRENT_MAP ([a-z0-9_]+)/i)?.[1];
    if (!current) throw new Error('O plugin não informou o mapa atual.');
    return current.toLowerCase();
  },

  async ensureMap(gameMapName) {
    const map = gameMapName?.trim().toLowerCase();
    if (!mapNamePattern.test(map)) throw new TypeError('Nome real de mapa inválido.');
    if (await this.currentMap() === map) return { ok: true, changed: false };
    const changed = await this.changeMap(map);
    if (!changed.ok) return changed;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await delay(1000);
      try { if (await this.currentMap() === map) return { ok: true, changed: true }; } catch { /* servidor reiniciando mapa */ }
    }
    throw new Error(`O servidor não confirmou o mapa ${map} em 30 segundos.`);
  },

  async changeMap(gameMapName) {
    const map = gameMapName?.trim().toLowerCase();
    if (!mapNamePattern.test(map)) throw new TypeError('Nome real de mapa inválido.');
    const response = await execute(`sm_match_map ${map}`);
    if (response.includes(`MIX_DISCORD_MAP_CHANGING ${map}`)) return { ok: true, gameMapName: map };
    if (response.includes(`MIX_DISCORD_MAP_NOT_FOUND ${map}`)) return { ok: false, error: 'MAP_NOT_FOUND' };
    throw new Error('Resposta inesperada ao trocar mapa no plugin.');
  },

  async prepareMatch({ matchId, format, gameMapName, password, team1Players, team2Players, team1Names, team2Names }) {
    const map = gameMapName?.trim().toLowerCase();
    if (!matchIdPattern.test(matchId) || !['MD1', 'MD3', 'MD5'].includes(format) || !mapNamePattern.test(map)) throw new TypeError('Dados básicos inválidos para preparar partida.');
    if (!/^[A-Za-z0-9_-]{8,32}$/.test(password)) throw new TypeError('Senha temporária inválida.');
    const teams = team1Players && team2Players
      ? [team1Players, team2Players]
      : [team1Names, team2Names].map((names) => names?.map((displayName) => ({ displayName, steamId64: '' })));
    if (teams.some((team) => !Array.isArray(team) || team.length === 0)) throw new TypeError('Times inválidos.');
    const normalizedNames = teams.flat().map((player) => assertSafePlayerName(player.displayName));
    if (new Set(normalizedNames.map((name) => name.toLocaleLowerCase('pt-BR'))).size !== normalizedNames.length) throw new TypeError('Os nomes dos jogadores precisam ser únicos na partida.');
    const response = await execute(`sm_match_prepare ${matchId} ${format} ${map} ${password}`);
    if (response.includes('MIX_DISCORD_MAP_NOT_FOUND')) return { ok: false, error: 'MAP_NOT_FOUND' };
    if (!response.includes(`MIX_DISCORD_SERVER_PREPARED ${matchId}`)) throw new Error('O plugin não confirmou a preparação da partida.');
    for (let teamIndex = 0; teamIndex < teams.length; teamIndex += 1) {
      for (const player of teams[teamIndex]) {
        const safeName = assertSafePlayerName(player.displayName);
        const steamId64 = String(player.steamId64 ?? '');
        if (steamId64 && !/^\d{17}$/.test(steamId64)) throw new TypeError('SteamID64 inválida na escalação.');
        const teamResponse = await execute(steamId64
          ? `sm_match_team ${teamIndex + 1} ${steamId64} "${safeName}"`
          : `sm_match_team ${teamIndex + 1} "${safeName}"`);
        if (!teamResponse.includes('MIX_DISCORD_TEAM_PLAYER_OK')) throw new Error('O plugin não confirmou um nome do time.');
      }
    }
    return { ok: true };
  },

  async getMatchStatus() {
    const response = await execute('sm_match_status');
    if (response.includes('MIX_DISCORD_MATCH_STATUS IDLE')) return { state: 'IDLE' };
    const revisionMatch = response.match(/MIX_DISCORD_STATE_REVISION (MATCH-\d{6}) (\d+)/);
    const revision = Number(revisionMatch?.[2] ?? 0);
    const withRevision = (status) => ({ ...status, revision });
    const ready = response.match(/MIX_DISCORD_ALL_PLAYERS_READY (MATCH-\d{6})/);
    if (ready) return withRevision({ state: 'ALL_PLAYERS_READY', matchId: ready[1] });
    const knife = response.match(/MIX_DISCORD_MATCH_STATUS KNIFE (MATCH-\d{6})/);
    if (knife) return withRevision({ state: 'KNIFE', matchId: knife[1] });
    const knifeResult = response.match(/MIX_DISCORD_KNIFE_RESULT (MATCH-\d{6}) ([12])/);
    if (knifeResult) return withRevision({ state: 'KNIFE_RESULT', matchId: knifeResult[1], winner: Number(knifeResult[2]) });
    const live = response.match(/MIX_DISCORD_MATCH_STATUS LIVE (MATCH-\d{6})(?: (\d+) (\d+))?(?: (\d+) (\d+))?/);
    if (live) return withRevision({ state: 'LIVE', matchId: live[1], team1Score: Number(live[2] ?? 0), team2Score: Number(live[3] ?? 0), active: Number(live[4] ?? 0), expected: Number(live[5] ?? 0) });
    const sub = response.match(/MIX_DISCORD_MATCH_STATUS SUB_REQUIRED (MATCH-\d{6}) "([^"]+)" (\d+) (\d+)/);
    if (sub) return withRevision({ state: 'SUB_REQUIRED', matchId: sub[1], playerName: sub[2], team1Score: Number(sub[3]), team2Score: Number(sub[4]) });
    const disconnected = response.match(/MIX_DISCORD_MATCH_STATUS DISCONNECTED (MATCH-\d{6}) "([^"]+)" (\d+) (\d+)/);
    if (disconnected) return withRevision({ state: 'DISCONNECTED', matchId: disconnected[1], playerName: disconnected[2], team1Score: Number(disconnected[3]), team2Score: Number(disconnected[4]) });
    const mapEnd = response.match(/MIX_DISCORD_MAP_END (MATCH-\d{6}) (\d+) (\d+) ([012])/);
    if (mapEnd) return withRevision({ state: 'MAP_FINISHED', matchId: mapEnd[1], team1Score: Number(mapEnd[2]), team2Score: Number(mapEnd[3]), winner: Number(mapEnd[4]) });
    const forfeit = response.match(/MIX_DISCORD_FORFEIT (MATCH-\d{6}) ([12]) ([12])/);
    if (forfeit) return withRevision({ state: 'FORFEIT', matchId: forfeit[1], loser: Number(forfeit[2]), winner: Number(forfeit[3]) });
    const waiting = response.match(/MIX_DISCORD_MATCH_STATUS WAITING (MATCH-\d{6}) (\d+) (\d+) (\d+)/);
    if (waiting) return withRevision({ state: 'WAITING_PLAYERS', matchId: waiting[1], ready: Number(waiting[2]), active: Number(waiting[3]), expected: Number(waiting[4]) });
    throw new Error('Resposta inesperada ao consultar estado da partida.');
  },

  async startKnife() {
    const response = await execute('sm_match_knife');
    if (response.includes('MIX_DISCORD_ERROR PLAYERS_NOT_READY')) return { ok: false, error: 'PLAYERS_NOT_READY' };
    const started = response.match(/MIX_DISCORD_KNIFE_STARTED (MATCH-\d{6})/);
    if (!started) throw new Error('O plugin não confirmou o início do knife.');
    return { ok: true, matchId: started[1] };
  },

  async forceStart() {
    const response = await execute('sm_forcestart');
    if (response.includes('MIX_DISCORD_ERROR INVALID_STATE')) return { ok: false, error: 'INVALID_STATE' };
    const started = response.match(/MIX_DISCORD_KNIFE_STARTED (MATCH-\d{6}) FORCED/);
    if (!started) throw new Error('O plugin não confirmou o início forçado.');
    return { ok: true, matchId: started[1] };
  },

  async restoreLive(team1Score, team2Score) {
    if (![team1Score, team2Score].every((score) => Number.isInteger(score) && score >= 0 && score <= 99)) throw new TypeError('Placar inválido para restauração.');
    const response = await execute(`sm_match_restore ${team1Score} ${team2Score}`);
    return { ok: response.includes('MIX_DISCORD_MATCH_RESTORED') };
  },

  async configureOvertime({ enabled = true, roundsPerSide = 3, startMoney = 10000 } = {}) {
    if (!Number.isInteger(roundsPerSide) || roundsPerSide < 1 || roundsPerSide > 15 || !Number.isInteger(startMoney) || startMoney < 800 || startMoney > 16000) throw new TypeError('Configuração de prorrogação inválida.');
    const response = await execute(`sm_match_overtime ${enabled ? 1 : 0} ${roundsPerSide} ${startMoney}`);
    return { ok: response.includes('MIX_DISCORD_OVERTIME_CONFIGURED') };
  },

  async configureWeaponLimit(weapon, limit) {
    const normalized = weapon?.trim().toLowerCase().replace(/^weapon_/, '');
    if (!/^[a-z0-9_]{2,31}$/.test(normalized) || !Number.isInteger(limit) || limit < 0 || limit > 10) throw new TypeError('Limite de arma inválido.');
    const response = await execute(`sm_match_weapon_limit ${normalized} ${limit}`);
    return { ok: response.includes(`MIX_DISCORD_WEAPON_LIMIT_CONFIGURED ${normalized} ${limit}`) };
  },

  async configureWeaponLimits(limits = {}) {
    for (const [weapon, limit] of Object.entries(limits)) await this.configureWeaponLimit(weapon, Number(limit));
    return { ok: true };
  },

  async configurePause({ votesRequired = 3, pausesPerTeam = 3, durationSeconds = 30, reconnectSeconds = 300 } = {}) {
    const values = [votesRequired, pausesPerTeam, durationSeconds, reconnectSeconds];
    if (!values.every(Number.isInteger) || votesRequired < 1 || votesRequired > 5 || pausesPerTeam < 0 || pausesPerTeam > 10
      || durationSeconds < 5 || durationSeconds > 300 || reconnectSeconds < 30 || reconnectSeconds > 900) throw new TypeError('Configuração de pausa inválida.');
    const response = await execute(`sm_match_pause_config ${votesRequired} ${pausesPerTeam} ${durationSeconds} ${reconnectSeconds}`);
    return { ok: response.includes('MIX_DISCORD_PAUSE_CONFIGURED') };
  },

  async configureCompetitiveFormat(format = 'MR13') {
    const normalized = format?.trim().toUpperCase();
    if (!['MR13', 'MR16'].includes(normalized)) throw new TypeError('Formato competitivo inválido.');
    const response = await execute(`sm_match_format_config ${normalized}`);
    return { ok: response.includes(`MIX_DISCORD_FORMAT_CONFIGURED ${normalized}`) };
  },

  async configureEconomy({ startMoney = 800, freezeTime = 15, roundTime = 1.75, buyTime = 0.25, c4Timer = 40 } = {}) {
    const numeric = [startMoney, freezeTime, roundTime, buyTime, c4Timer];
    if (!numeric.every(Number.isFinite) || !Number.isInteger(startMoney) || startMoney < 0 || startMoney > 16000
      || !Number.isInteger(freezeTime) || freezeTime < 0 || freezeTime > 60 || roundTime < 0.5 || roundTime > 10
      || buyTime < 0 || buyTime > 10 || !Number.isInteger(c4Timer) || c4Timer < 10 || c4Timer > 120) throw new TypeError('Configuração de economia inválida.');
    const response = await execute(`sm_match_economy_config ${startMoney} ${freezeTime} ${roundTime} ${buyTime} ${c4Timer} 0`);
    return { ok: response.includes('MIX_DISCORD_ECONOMY_CONFIGURED') };
  },

  async configureForfeit({ fullTeamVotes = 5, shortTeamVotes = 4, minimumRound = 0 } = {}) {
    if (![fullTeamVotes, shortTeamVotes, minimumRound].every(Number.isInteger) || fullTeamVotes < 1 || fullTeamVotes > 5
      || shortTeamVotes < 1 || shortTeamVotes > 5 || minimumRound < 0 || minimumRound > 60) throw new TypeError('Configuração de rendição inválida.');
    const response = await execute(`sm_match_forfeit_config ${fullTeamVotes} ${shortTeamVotes} ${minimumRound}`);
    return { ok: response.includes('MIX_DISCORD_FORFEIT_CONFIGURED') };
  },

  async configureDemo({ enabled = true, prefix = 'MIX', directory = '' } = {}) {
    if (!/^[A-Za-z0-9_-]{1,31}$/.test(prefix) || (directory && !/^[A-Za-z0-9_-]{1,63}$/.test(directory))) throw new TypeError('Configuração de demo inválida.');
    const response = await execute(`sm_match_demo_config ${enabled ? 1 : 0} ${prefix} ${directory || 'none'}`);
    return { ok: response.includes('MIX_DISCORD_DEMO_CONFIGURED') };
  },

  async configurePlayerLimit(limit = 10) {
    if (!Number.isInteger(limit) || limit < 2 || limit > 10) throw new TypeError('Limite de jogadores inválido.');
    const response = await execute(`sm_match_player_limit ${limit}`);
    return { ok: response.includes(`MIX_DISCORD_PLAYER_LIMIT_CONFIGURED ${limit}`) };
  },

  async startNextMap(gameMapName) {
    const map = gameMapName?.trim().toLowerCase();
    if (!mapNamePattern.test(map)) throw new TypeError('Nome real de mapa inválido.');
    const response = await execute(`sm_match_next_map ${map}`);
    if (response.includes(`MIX_DISCORD_MAP_NOT_FOUND ${map}`)) return { ok: false, error: 'MAP_NOT_FOUND' };
    if (!response.includes(`MIX_DISCORD_NEXT_MAP ${map}`)) throw new Error('O plugin não confirmou o próximo mapa.');
    return { ok: true };
  },

  async cancelMatch() {
    const response = await execute(`sm_match_cancel ${await getDefaultServerPassword()}`);
    return { ok: response.includes('MIX_DISCORD_MATCH_CANCELLED') };
  },

  async substitutePlayer(oldDisplayName, newDisplayName, newSteamId64, gunPreferences = {}) {
    const oldName = assertSafePlayerName(oldDisplayName);
    const newName = assertSafePlayerName(newDisplayName);
    const steamId64 = String(newSteamId64 ?? '');
    if (!/^\d{17}$/.test(steamId64)) throw new TypeError('SteamID64 inválida para o substituto.');
    const heavyPistol = gunPreferences?.heavyPistol === 'r8' || gunPreferences?.heavyPistol === 1 ? 1 : 0;
    const m4 = ['m4a1_silencer', 'm4a1-s'].includes(gunPreferences?.m4) || gunPreferences?.m4 === 1 ? 1 : 0;
    const ctPistol = ['p2000', 'hkp2000'].includes(gunPreferences?.ctPistol) || gunPreferences?.ctPistol === 1 ? 1 : 0;
    const tPistol = ['cz75', 'cz75a'].includes(gunPreferences?.tPistol) || gunPreferences?.tPistol === 1 ? 1 : 0;
    const response = await execute(`sm_match_sub "${oldName}" ${steamId64} "${newName}" ${heavyPistol} ${m4} ${ctPistol} ${tPistol}`);
    if (response.includes('MIX_DISCORD_SUBSTITUTION_OK')) {
      const captured = response.match(/MIX_DISCORD_SUBSTITUTION_STATS "([^"]+)" ([\d ]+)/);
      const values = captured?.[2]?.trim().split(/\s+/).map(Number) ?? [];
      const keys = ['kills', 'deaths', 'damage', 'headshots', 'teamKills', 'rounds', 'assists', 'utilityDamage', 'entryKills', 'entryDeaths', 'plants', 'defuses', 'flashAssists', 'trades', 'clutches', 'roundsPlayed'];
      return { ok: true, snapshot: captured ? { displayName: captured[1], ...Object.fromEntries(keys.map((key, index) => [key, values[index] ?? 0])) } : null };
    }
    if (response.includes('PLAYER_NOT_FOUND')) return { ok: false, error: 'PLAYER_NOT_FOUND' };
    if (response.includes('PLAYER_ALREADY_AUTHORIZED')) return { ok: false, error: 'PLAYER_ALREADY_AUTHORIZED' };
    if (response.includes('INVALID_STATE_OR_ARGUMENTS')) return { ok: false, error: 'INVALID_STATE_OR_ARGUMENTS' };
    throw new Error('O plugin recusou a substituição.');
  },
};
