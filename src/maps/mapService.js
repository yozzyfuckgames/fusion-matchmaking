import { mapStore } from '../storage/mapStore.js';

const gameMapPattern = /^[a-z0-9_]+$/;
const mapTypes = new Set(['NORMAL', 'FPS', 'BOTH']);

export class MapError extends Error {
  constructor(code, message) { super(message); this.name = 'MapError'; this.code = code; }
}

export function createMapService(repository = mapStore, now = () => new Date()) {
  return Object.freeze({
    async add({ gameMapName, displayName, poolType = 'NORMAL' }) {
      const realName = gameMapName.trim().toLowerCase();
      const shownName = displayName.trim();
      if (!gameMapPattern.test(realName)) throw new MapError('INVALID_GAME_MAP', 'O mapa real aceita apenas letras minúsculas, números e underscore, sem .bsp.');
      if (shownName.length < 2 || shownName.length > 60) throw new MapError('INVALID_DISPLAY_NAME', 'O nome exibido deve ter entre 2 e 60 caracteres.');
      const type = String(poolType).toUpperCase();
      if (!mapTypes.has(type)) throw new MapError('INVALID_POOL_TYPE', 'O tipo do mapa deve ser NORMAL, FPS ou BOTH.');
      const timestamp = now().toISOString();
      const previous = await repository.get(realName);
      const map = { gameMapName: realName, displayName: shownName, poolType: type, enabled: true, createdAt: previous?.createdAt ?? timestamp, updatedAt: timestamp };
      await repository.save(map);
      return map;
    },
    async disable(gameMapName) {
      const map = await repository.get(gameMapName.trim().toLowerCase());
      if (!map) throw new MapError('NOT_FOUND', 'Mapa não encontrado no pool.');
      map.enabled = false; map.updatedAt = now().toISOString();
      await repository.save(map); return map;
    },
    async remove(gameMapName) {
      const id = gameMapName.trim().toLowerCase();
      if (!gameMapPattern.test(id)) throw new MapError('INVALID_GAME_MAP', 'Nome real de mapa inválido.');
      const map = await repository.remove(id);
      if (!map) throw new MapError('NOT_FOUND', 'Mapa não encontrado no pool.');
      return map;
    },
    async setType(gameMapName, poolType) {
      const map = await repository.get(gameMapName.trim().toLowerCase());
      if (!map) throw new MapError('NOT_FOUND', 'Mapa não encontrado no pool.');
      const type = String(poolType).toUpperCase();
      if (!mapTypes.has(type)) throw new MapError('INVALID_POOL_TYPE', 'O tipo do mapa deve ser NORMAL, FPS ou BOTH.');
      map.poolType = type; map.updatedAt = now().toISOString();
      await repository.save(map); return map;
    },
    async list({ enabledOnly = false, poolType = null } = {}) {
      const maps = await repository.getAll();
      const requested = poolType ? String(poolType).toUpperCase() : null;
      return maps.filter((map) => (!enabledOnly || map.enabled)
        && (!requested || (map.poolType ?? 'NORMAL') === 'BOTH' || (map.poolType ?? 'NORMAL') === requested))
        .map((map) => ({ ...map, poolType: map.poolType ?? 'NORMAL' }))
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
    },
  });
}

export const mapService = createMapService();
