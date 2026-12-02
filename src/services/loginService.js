import { createHash, randomInt } from 'node:crypto';

import { loginCodeStore } from '../storage/loginCodeStore.js';
import { playerStore } from '../storage/playerStore.js';

const CODE_TTL_MS = 10 * 60_000;

function codeHash(code) {
  return createHash('sha256').update(`mix-login:${code.trim().toUpperCase()}`).digest('hex');
}

function cleanExpired(state, nowMs) {
  for (const [hash, entry] of Object.entries(state.codes ?? {})) {
    if (Date.parse(entry.expiresAt) <= nowMs || entry.usedAt) delete state.codes[hash];
  }
  for (const [claimId, entry] of Object.entries(state.processedClaims ?? {})) {
    if (Date.parse(entry.processedAt) + 24 * 60 * 60_000 <= nowMs) delete state.processedClaims[claimId];
  }
}

export function createLoginService({ codes = loginCodeStore, players = playerStore, now = () => new Date(), generateCode = () => String(randomInt(100000, 1_000_000)) } = {}) {
  return Object.freeze({
    async createCode(discordId) {
      const createdAt = now();
      let plainCode;
      await codes.update((state) => {
        state.codes ??= {};
        state.processedClaims ??= {};
        cleanExpired(state, createdAt.getTime());
        for (const [hash, entry] of Object.entries(state.codes)) {
          if (entry.discordId === discordId) delete state.codes[hash];
        }
        do plainCode = generateCode(); while (state.codes[codeHash(plainCode)]);
        state.codes[codeHash(plainCode)] = {
          discordId,
          createdAt: createdAt.toISOString(),
          expiresAt: new Date(createdAt.getTime() + CODE_TTL_MS).toISOString(),
        };
        return state;
      });
      return { code: plainCode, expiresAt: new Date(createdAt.getTime() + CODE_TTL_MS).toISOString() };
    },

    async claim({ claimId, code, steamId64, gameName }) {
      if (!/^\d{6}$/.test(code) || !/^\d{17}$/.test(steamId64)) return { ok: false, reason: 'Código ou SteamID inválido.' };
      const timestamp = now();
      let result;
      await codes.update(async (state) => {
        state.codes ??= {};
        state.processedClaims ??= {};
        cleanExpired(state, timestamp.getTime());
        if (state.processedClaims[claimId]) {
          result = state.processedClaims[claimId].result;
          return state;
        }
        const entry = state.codes[codeHash(code)];
        if (!entry) {
          result = { ok: false, reason: 'Código inexistente, usado ou expirado.' };
        } else {
          const allPlayers = await players.getAll();
          const owner = allPlayers.find((player) => player.discordId !== entry.discordId && player.steamId64 === steamId64);
          if (owner) {
            result = { ok: false, reason: 'Esta conta Steam já está vinculada a outro Discord.' };
          } else {
            const profile = await players.get(entry.discordId);
            if (!profile) {
              result = { ok: false, reason: 'Crie seu perfil entrando na fila ou usando /mudarnome antes do login.' };
            } else {
              profile.steamId64 = steamId64;
              profile.lastGameName = String(gameName ?? '').slice(0, 63);
              profile.linkedAt = timestamp.toISOString();
              profile.updatedAt = timestamp.toISOString();
              await players.save(profile);
              result = { ok: true, discordId: entry.discordId };
              delete state.codes[codeHash(code)];
            }
          }
        }
        state.processedClaims[claimId] = { processedAt: timestamp.toISOString(), result };
        return state;
      });
      return result;
    },
  });
}

export const loginService = createLoginService();
