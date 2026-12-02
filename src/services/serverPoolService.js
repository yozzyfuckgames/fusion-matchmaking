import { configStore } from '../storage/configStore.js';
import { gameServerService } from './gameServerService.js';

export class ServerPoolError extends Error {
  constructor(code, message) { super(message); this.name = 'ServerPoolError'; this.code = code; }
}

function serverIdFromName(name) {
  const id = String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28);
  if (!id) throw new ServerPoolError('INVALID_NAME', 'O nome precisa gerar um identificador válido.');
  return `srv-${id}`;
}

function validateServer(input) {
  const host = String(input.host ?? '').trim();
  const port = Number(input.port);
  const rconPassword = String(input.rconPassword ?? '');
  const publicAddress = String(input.publicAddress ?? '').trim();
  const defaultPassword = String(input.defaultPassword ?? '').trim();
  if (!/^[A-Za-z0-9.:_-]{1,253}$/.test(host)) throw new ServerPoolError('INVALID_HOST', 'IP ou host inválido.');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ServerPoolError('INVALID_PORT', 'Porta inválida.');
  if (!rconPassword || rconPassword.length > 128 || /[\r\n]/.test(rconPassword)) throw new ServerPoolError('INVALID_RCON', 'Senha RCON inválida.');
  if (!publicAddress || publicAddress.length > 128 || /[`\r\n]/.test(publicAddress)) throw new ServerPoolError('INVALID_ADDRESS', 'Endereço público inválido.');
  if (!/^[A-Za-z0-9_-]{8,32}$/.test(defaultPassword)) throw new ServerPoolError('INVALID_PASSWORD', 'A senha padrão deve ter 8 a 32 caracteres seguros.');
  const type = String(input.type ?? 'NORMAL').toUpperCase();
  if (!['NORMAL', 'FPS'].includes(type)) throw new ServerPoolError('INVALID_TYPE', 'O tipo deve ser NORMAL ou FPS.');
  return { host, port, rconPassword, publicAddress, defaultPassword, type };
}

function configuredServers(config) {
  const primary = {
    id: 'primary', name: 'Servidor principal', primary: true,
    type: String(config.gameServer?.type ?? 'NORMAL').toUpperCase(),
    enabled: config.gameServer?.enabled !== false,
    maintenance: config.gameServer?.maintenance === true,
    publicAddress: config.gameServer?.publicAddress ?? process.env.CSGO_PUBLIC_ADDRESS ?? process.env.CSS_PUBLIC_ADDRESS ?? null,
  };
  return [primary, ...(config.gameServers ?? []).map((server) => ({ ...server, type: String(server.type ?? 'NORMAL').toUpperCase(), primary: false }))];
}

export function createServerPoolService({ config = configStore, gameServers = gameServerService, now = () => new Date() } = {}) {
  const reserve = async (serverId, matchId) => {
    let acquired = false;
    await config.update((current) => {
      current.serverReservations ??= {};
      const existing = current.serverReservations[serverId];
      if (!existing || existing.matchId === matchId) {
        current.serverReservations[serverId] = { matchId, reservedAt: now().toISOString() };
        acquired = true;
      }
      return current;
    });
    return acquired;
  };

  const releaseReservation = async (serverId, matchId = null) => {
    let released = false;
    await config.update((current) => {
      current.serverReservations ??= {};
      const existing = current.serverReservations[serverId];
      if (existing && (!matchId || existing.matchId === matchId)) {
        delete current.serverReservations[serverId];
        released = true;
      }
      return current;
    });
    return released;
  };

  return Object.freeze({
    async list() {
      const current = await config.get();
      return configuredServers(current).map((server) => ({
        ...server,
        rconPassword: undefined,
        defaultPassword: undefined,
        reservation: current.serverReservations?.[server.id] ?? null,
      }));
    },

    async add(input) {
      const clean = validateServer(input);
      const name = String(input.name ?? '').trim();
      if (name.length < 2 || name.length > 50) throw new ServerPoolError('INVALID_NAME', 'O nome deve ter entre 2 e 50 caracteres.');
      const id = serverIdFromName(name);
      let created;
      await config.update((current) => {
        current.gameServers ??= [];
        if (current.gameServers.some((server) => server.id === id || server.name.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR'))) {
          throw new ServerPoolError('SERVER_EXISTS', 'Já existe um servidor com esse nome ou identificador.');
        }
        created = { id, name, ...clean, enabled: true, maintenance: false, createdAt: now().toISOString() };
        current.gameServers.push(created);
        return current;
      });
      return { ...created, rconPassword: undefined, defaultPassword: undefined };
    },

    async edit(serverId, changes) {
      if (serverId === 'primary') throw new ServerPoolError('PRIMARY_LEGACY', 'Edite o servidor principal pelos comandos /mudarip, /senharcon e /senhaservidor.');
      let updated;
      await config.update((current) => {
        const server = (current.gameServers ?? []).find((entry) => entry.id === serverId);
        if (!server) throw new ServerPoolError('NOT_FOUND', 'Servidor não encontrado.');
        const merged = validateServer({ ...server, ...changes });
        if (changes.name != null) {
          const name = String(changes.name).trim();
          if (name.length < 2 || name.length > 50) throw new ServerPoolError('INVALID_NAME', 'Nome inválido.');
          server.name = name;
        }
        Object.assign(server, merged, { updatedAt: now().toISOString() });
        updated = { ...server };
        return current;
      });
      return { ...updated, rconPassword: undefined, defaultPassword: undefined };
    },

    async remove(serverId) {
      if (serverId === 'primary') throw new ServerPoolError('PRIMARY_REQUIRED', 'O servidor principal não pode ser removido do pool.');
      let removed;
      await config.update((current) => {
        if (current.serverReservations?.[serverId]) throw new ServerPoolError('SERVER_BUSY', 'O servidor está reservado para uma partida.');
        const index = (current.gameServers ?? []).findIndex((server) => server.id === serverId);
        if (index < 0) throw new ServerPoolError('NOT_FOUND', 'Servidor não encontrado.');
        [removed] = current.gameServers.splice(index, 1);
        return current;
      });
      return { ...removed, rconPassword: undefined, defaultPassword: undefined };
    },

    async setMaintenance(serverId, maintenance) {
      await config.update((current) => {
        if (serverId === 'primary') {
          current.gameServer ??= {};
          current.gameServer.maintenance = maintenance;
        } else {
          const server = (current.gameServers ?? []).find((entry) => entry.id === serverId);
          if (!server) throw new ServerPoolError('NOT_FOUND', 'Servidor não encontrado.');
          server.maintenance = maintenance;
        }
        return current;
      });
      return { serverId, maintenance };
    },

    async setType(serverId, type) {
      const normalized = String(type).toUpperCase();
      if (!['NORMAL', 'FPS'].includes(normalized)) throw new ServerPoolError('INVALID_TYPE', 'O tipo deve ser NORMAL ou FPS.');
      await config.update((current) => {
        if (current.serverReservations?.[serverId]) throw new ServerPoolError('SERVER_BUSY', 'Não altere o tipo de um servidor ocupado.');
        if (serverId === 'primary') {
          current.gameServer ??= {};
          current.gameServer.type = normalized;
        } else {
          const server = (current.gameServers ?? []).find((entry) => entry.id === serverId);
          if (!server) throw new ServerPoolError('NOT_FOUND', 'Servidor não encontrado.');
          server.type = normalized;
        }
        return current;
      });
      return { serverId, type: normalized };
    },

    async test(serverId) {
      const current = await config.get();
      if (!configuredServers(current).some((server) => server.id === serverId)) throw new ServerPoolError('NOT_FOUND', 'Servidor não encontrado.');
      return gameServers.forServer(serverId).ping();
    },

    async allocate(matchId, requestedType = null) {
      const initial = await config.get();
      const existing = Object.entries(initial.serverReservations ?? {}).find(([, reservation]) => reservation.matchId === matchId);
      if (existing) {
        const server = configuredServers(initial).find((entry) => entry.id === existing[0]);
        if (server) return server;
      }
      const normalizedType = requestedType ? String(requestedType).toUpperCase() : null;
      const candidates = configuredServers(initial).filter((server) => server.enabled !== false && !server.maintenance && !initial.serverReservations?.[server.id]
        && (!normalizedType || server.type === normalizedType));
      const failures = [];
      for (const candidate of candidates) {
        if (!await reserve(candidate.id, matchId)) continue;
        try {
          await gameServers.forServer(candidate.id).ping();
          return candidate;
        } catch (error) {
          failures.push(`${candidate.name}: ${error.message}`);
          await releaseReservation(candidate.id, matchId);
        }
      }
      const detail = failures.length ? ` Falhas: ${failures.join(' | ')}` : '';
      throw new ServerPoolError('NO_SERVER_AVAILABLE', `Nenhum servidor ${normalizedType ?? ''} livre e online está disponível.${detail}`.replace('  ', ' '));
    },

    async releaseMatch(matchId) {
      const current = await config.get();
      const ids = Object.entries(current.serverReservations ?? {}).filter(([, reservation]) => reservation.matchId === matchId).map(([id]) => id);
      for (const id of ids) await releaseReservation(id, matchId);
      return ids;
    },

    async forceRelease(serverId) {
      return releaseReservation(serverId);
    },

    async reconcile(activeMatchIds) {
      const active = activeMatchIds instanceof Set ? activeMatchIds : new Set(activeMatchIds ?? []);
      const released = [];
      await config.update((current) => {
        current.serverReservations ??= {};
        for (const [serverId, reservation] of Object.entries(current.serverReservations)) {
          const exists = configuredServers(current).some((server) => server.id === serverId);
          if (!exists || !active.has(reservation.matchId)) {
            delete current.serverReservations[serverId];
            released.push(serverId);
          }
        }
        return current;
      });
      return released;
    },
  });
}

export const serverPoolService = createServerPoolService();
