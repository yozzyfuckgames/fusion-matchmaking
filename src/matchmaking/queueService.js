import { queueStore } from '../storage/queueStore.js';

export class QueueError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'QueueError';
    this.code = code;
  }
}

export function createQueueService(repository = queueStore, now = () => new Date()) {
  return Object.freeze({
    async create({ guildId, channelId, voiceChannelId, name, requiredPlayers, requireVoiceChannel = true, createdBy }) {
      if (![2, 4, 6, 8, 10].includes(requiredPlayers)) {
        throw new QueueError('INVALID_SIZE', 'Escolha um formato válido: 1v1, 2v2, 3v3, 4v4 ou 5v5.');
      }

      const id = `QUEUE-${channelId}`;
      const timestamp = now().toISOString();

      return repository.transact((queues) => {
        const existing = queues[id];
        if (existing && existing.status !== 'CLOSED') {
          throw new QueueError('QUEUE_EXISTS', 'Já existe uma fila ativa nesse canal.');
        }

        const queue = {
          id,
          guildId,
          channelId,
          voiceChannelId,
          messageId: null,
          name,
          requiredPlayers,
          requireVoiceChannel,
          status: 'OPEN',
          players: [],
          partyGroups: [],
          createdBy,
          createdAt: timestamp,
          updatedAt: timestamp,
        };

        queues[id] = queue;
        return structuredClone(queue);
      });
    },

    async get(queueId) {
      return repository.get(queueId);
    },

    async setMessageId(queueId, messageId) {
      return repository.transact((queues) => {
        const queue = queues[queueId];
        if (!queue) {
          throw new QueueError('NOT_FOUND', 'Fila não encontrada.');
        }
        queue.messageId = messageId;
        queue.updatedAt = now().toISOString();
        return structuredClone(queue);
      });
    },

    async openNextMatch(queueId) {
      return repository.transact((queues) => {
        const queue = queues[queueId];
        if (!queue || queue.status !== 'LOCKED') throw new QueueError('QUEUE_NOT_LOCKED', 'A fila não está reservada para uma partida.');
        queue.players = [];
        queue.partyGroups = [];
        queue.status = 'OPEN';
        queue.previousMatchId = queue.matchId;
        delete queue.matchId;
        queue.messageId = null;
        queue.updatedAt = now().toISOString();
        queue.lastResetReason = 'NEXT_MATCH';
        queue.lastResetAt = queue.updatedAt;
        delete queue.lastActivity;
        return structuredClone(queue);
      });
    },

    async join({ queueId, userId, isBot, voiceChannelId }) {
      return repository.transact((queues) => {
        const queue = queues[queueId];
        if (!queue) {
          throw new QueueError('NOT_FOUND', 'Fila não encontrada.');
        }
        if (isBot) {
          throw new QueueError('BOT_NOT_ALLOWED', 'Bots não podem entrar na fila.');
        }
        if (queue.status !== 'OPEN') {
          throw new QueueError('QUEUE_NOT_OPEN', 'Essa fila não está aberta.');
        }
        if (queue.requireVoiceChannel && voiceChannelId !== queue.voiceChannelId) {
          throw new QueueError('VOICE_REQUIRED', 'Entre na call configurada antes de entrar na fila.');
        }
        if (queue.players.includes(userId)) {
          throw new QueueError('ALREADY_JOINED', 'Você já está nessa fila.');
        }

        const conflictingQueue = Object.values(queues).find(
          (candidate) => candidate.id !== queueId
            && candidate.status !== 'CLOSED'
            && candidate.players.includes(userId),
        );
        if (conflictingQueue) {
          throw new QueueError('OTHER_QUEUE', 'Você já participa de outra fila ativa.');
        }

        queue.players.push(userId);
        queue.updatedAt = now().toISOString();
        queue.lastActivity = { type: 'JOIN', userId, timestamp: queue.updatedAt };
        if (queue.players.length >= queue.requiredPlayers) {
          queue.status = 'READY';
        }
        return structuredClone(queue);
      });
    },

    async joinParty({ queueId, captainId, party, members }) {
      if (party.captainId !== captainId) throw new QueueError('CAPTAIN_ONLY', 'Somente o capitão pode colocar a party na fila.');
      if (!Array.isArray(members) || members.length !== party.members.length) throw new QueueError('INVALID_PARTY', 'Não foi possível validar todos os membros da party.');
      return repository.transact((queues) => {
        const queue = queues[queueId];
        if (!queue || queue.status !== 'OPEN') throw new QueueError('QUEUE_NOT_OPEN', 'Essa fila não está aberta.');
        if (members.length > queue.requiredPlayers / 2) throw new QueueError('PARTY_TOO_LARGE', `A party possui ${members.length} jogadores, mas cada time comporta somente ${queue.requiredPlayers / 2}.`);
        if (queue.players.length + members.length > queue.requiredPlayers) throw new QueueError('QUEUE_CAPACITY', 'A party não cabe nas vagas restantes.');
        for (const member of members) {
          if (member.isBot) throw new QueueError('BOT_NOT_ALLOWED', 'Bots não podem entrar na fila.');
          if (queue.requireVoiceChannel && member.voiceChannelId !== queue.voiceChannelId) throw new QueueError('VOICE_REQUIRED', `O membro ${member.userId} não está na call configurada.`);
          if (queue.players.includes(member.userId)) throw new QueueError('ALREADY_JOINED', `O membro ${member.userId} já está na fila.`);
          const conflict = Object.values(queues).find((candidate) => candidate.id !== queueId && candidate.status !== 'CLOSED' && candidate.players.includes(member.userId));
          if (conflict) throw new QueueError('OTHER_QUEUE', `O membro ${member.userId} já participa de outra fila.`);
        }
        queue.players.push(...members.map((member) => member.userId));
        queue.partyGroups ??= [];
        queue.partyGroups.push({ partyId: party.id, name: party.name, memberIds: members.map((member) => member.userId) });
        queue.updatedAt = now().toISOString();
        queue.lastActivity = { type: 'JOIN', userId: members.at(-1).userId, userIds: members.map((member) => member.userId), timestamp: queue.updatedAt };
        if (queue.players.length === queue.requiredPlayers) queue.status = 'READY';
        return structuredClone(queue);
      });
    },

    async leave({ queueId, userId }) {
      return repository.transact((queues) => {
        const queue = queues[queueId];
        if (!queue) {
          throw new QueueError('NOT_FOUND', 'Fila não encontrada.');
        }
        if (queue.status === 'LOCKED') {
          throw new QueueError('MATCH_STARTED', 'A partida já foi formada e não é mais possível sair pela fila.');
        }
        const index = queue.players.indexOf(userId);
        if (index === -1) {
          throw new QueueError('NOT_JOINED', 'Você não está nessa fila.');
        }
        queue.partyGroups ??= [];
        const partyGroup = queue.partyGroups.find((group) => group.memberIds.includes(userId));
        const leavingIds = partyGroup?.memberIds ?? [userId];
        queue.players = queue.players.filter((id) => !leavingIds.includes(id));
        if (partyGroup) queue.partyGroups = queue.partyGroups.filter((group) => group.partyId !== partyGroup.partyId);
        if (queue.status === 'READY') {
          queue.status = 'OPEN';
        }
        queue.updatedAt = now().toISOString();
        queue.lastActivity = { type: 'LEAVE', userId, userIds: leavingIds, timestamp: queue.updatedAt };
        queue.alertedThresholds = (queue.alertedThresholds ?? []).filter((threshold) => threshold <= queue.players.length);
        return structuredClone(queue);
      });
    },

    async removePlayersEverywhere(userIds, reason = 'MATCH_TERMINATED') {
      const wanted = new Set(userIds ?? []);
      if (!wanted.size) return [];
      return repository.transact((queues) => {
        const changed = [];
        for (const queue of Object.values(queues)) {
          if (!Array.isArray(queue.players) || !queue.players.some((id) => wanted.has(id))) continue;
          queue.players = queue.players.filter((id) => !wanted.has(id));
          queue.partyGroups = (queue.partyGroups ?? []).flatMap((group) => {
            const memberIds = group.memberIds.filter((id) => !wanted.has(id));
            return memberIds.length > 1 ? [{ ...group, memberIds }] : [];
          });
          if (queue.status === 'READY') queue.status = 'OPEN';
          if (queue.status === 'LOCKED' && queue.players.length === 0) {
            queue.previousMatchId = queue.matchId;
            delete queue.matchId;
            queue.status = 'OPEN';
          }
          queue.alertedThresholds = (queue.alertedThresholds ?? []).filter((threshold) => threshold <= queue.players.length);
          queue.updatedAt = now().toISOString();
          queue.lastResetReason = reason;
          changed.push(structuredClone(queue));
        }
        return changed;
      });
    },

    async reset(queueId, reason = 'ADMIN_RESET') {
      return repository.transact((queues) => {
        const queue = queues[queueId];
        if (!queue || queue.status === 'LOCKED') throw new QueueError('QUEUE_NOT_RESETTABLE', 'A fila não existe ou já está reservada para uma partida.');
        queue.players = []; queue.partyGroups = []; queue.status = 'OPEN'; delete queue.matchId;
        queue.alertedThresholds = [];
        queue.lastResetReason = reason; queue.lastResetAt = now().toISOString(); queue.updatedAt = queue.lastResetAt;
        return structuredClone(queue);
      });
    },

    async reconfigure({ queueId, name, requiredPlayers, requireVoiceChannel }) {
      return repository.transact((queues) => {
        const queue = queues[queueId];
        if (!queue || !['OPEN', 'READY'].includes(queue.status)) {
          throw new QueueError('QUEUE_NOT_EDITABLE', 'A fila não existe ou já está reservada para uma partida.');
        }
        if (requiredPlayers !== undefined) {
          if (![2, 4, 6, 8, 10].includes(requiredPlayers)) {
            throw new QueueError('INVALID_SIZE', 'Escolha um formato válido: 1v1, 2v2, 3v3, 4v4 ou 5v5.');
          }
          if (requiredPlayers < queue.players.length) {
            throw new QueueError('QUEUE_TOO_FULL', 'Remova jogadores antes de reduzir a fila para esse tamanho.');
          }
          if ((queue.partyGroups ?? []).some((group) => group.memberIds.length > requiredPlayers / 2)) {
            throw new QueueError('PARTY_TOO_LARGE', 'Uma party presente na fila não cabe no novo tamanho de time.');
          }
          queue.requiredPlayers = requiredPlayers;
        }
        if (typeof name === 'string' && name.trim()) queue.name = name.trim();
        if (typeof requireVoiceChannel === 'boolean') queue.requireVoiceChannel = requireVoiceChannel;
        queue.status = queue.players.length >= queue.requiredPlayers ? 'READY' : 'OPEN';
        queue.updatedAt = now().toISOString();
        return structuredClone(queue);
      });
    },

    async removePlayer({ queueId, userId }) {
      return repository.transact((queues) => {
        const queue = queues[queueId];
        if (!queue || queue.status === 'LOCKED') throw new QueueError('QUEUE_NOT_EDITABLE', 'A fila não existe ou já está reservada.');
        const index = queue.players.indexOf(userId);
        if (index < 0) throw new QueueError('NOT_JOINED', 'Esse jogador não está na fila.');
        queue.players.splice(index, 1); queue.status = 'OPEN'; queue.updatedAt = now().toISOString();
        queue.partyGroups ??= [];
        queue.partyGroups = queue.partyGroups.flatMap((group) => {
          if (!group.memberIds.includes(userId)) return [group];
          const memberIds = group.memberIds.filter((id) => id !== userId);
          return memberIds.length > 1 ? [{ ...group, memberIds }] : [];
        });
        queue.lastActivity = { type: 'LEAVE', userId, timestamp: queue.updatedAt, administrative: true };
        return structuredClone(queue);
      });
    },

    async remove(queueId) {
      return repository.remove(queueId);
    },
  });
}

export const queueService = createQueueService();
