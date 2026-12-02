import { randomUUID } from 'node:crypto';

import { partyStore } from '../storage/partyStore.js';

export class PartyError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'PartyError';
    this.code = code;
  }
}

function normalizeName(name) {
  return name.trim().replace(/\s+/g, ' ');
}

function findParty(parties, guildId, nameOrId) {
  const needle = normalizeName(nameOrId).toLocaleLowerCase('pt-BR');
  return Object.values(parties).find((party) => party.guildId === guildId
    && (party.id.toLocaleLowerCase('pt-BR') === needle
      || party.name.toLocaleLowerCase('pt-BR') === needle));
}

function requireParty(parties, guildId, nameOrId) {
  const party = findParty(parties, guildId, nameOrId);
  if (!party) throw new PartyError('NOT_FOUND', 'Party não encontrada neste servidor.');
  return party;
}

function requireCaptain(party, userId) {
  if (party.captainId !== userId) {
    throw new PartyError('CAPTAIN_ONLY', 'Somente o capitão dessa party pode fazer isso.');
  }
}

export function createPartyService(repository = partyStore, now = () => new Date(), makeId = randomUUID) {
  return Object.freeze({
    async create({ guildId, name, captainId }) {
      const cleanName = normalizeName(name);
      if (cleanName.length < 2 || cleanName.length > 50) {
        throw new PartyError('INVALID_NAME', 'O nome da party deve ter entre 2 e 50 caracteres.');
      }
      return repository.transact((parties) => {
        if (findParty(parties, guildId, cleanName)) {
          throw new PartyError('NAME_EXISTS', 'Já existe uma party com esse nome neste servidor.');
        }
        const timestamp = now().toISOString();
        const party = {
          id: `PARTY-${makeId()}`,
          guildId,
          name: cleanName,
          captainId,
          members: [captainId],
          invites: [],
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        parties[party.id] = party;
        return structuredClone(party);
      });
    },

    async get(id) { return repository.get(id); },

    async view({ guildId, nameOrId }) {
      const parties = await repository.getAll();
      const party = findParty(Object.fromEntries(parties.map((item) => [item.id, item])), guildId, nameOrId);
      if (!party) throw new PartyError('NOT_FOUND', 'Party não encontrada neste servidor.');
      return party;
    },

    async listForUser({ guildId, userId }) {
      return (await repository.getAll()).filter((party) => party.guildId === guildId
        && (party.members.includes(userId) || party.invites.includes(userId)));
    },

    async invite({ guildId, nameOrId, captainId, userId, isBot = false }) {
      if (isBot) throw new PartyError('BOT_NOT_ALLOWED', 'Bots não podem participar de parties.');
      return repository.transact((parties) => {
        const party = requireParty(parties, guildId, nameOrId);
        requireCaptain(party, captainId);
        if (party.members.includes(userId)) throw new PartyError('ALREADY_MEMBER', 'Esse jogador já está na party.');
        if (party.invites.includes(userId)) throw new PartyError('ALREADY_INVITED', 'Esse jogador já possui convite pendente.');
        party.invites.push(userId);
        party.updatedAt = now().toISOString();
        return structuredClone(party);
      });
    },

    async respondInvite({ partyId, userId, accept }) {
      return repository.transact((parties) => {
        const party = parties[partyId];
        if (!party) throw new PartyError('NOT_FOUND', 'Essa party não existe mais.');
        if (!party.invites.includes(userId)) {
          throw new PartyError('NOT_INVITED', 'Este convite não pertence a você ou já foi respondido.');
        }
        party.invites = party.invites.filter((id) => id !== userId);
        if (accept && !party.members.includes(userId)) party.members.push(userId);
        party.updatedAt = now().toISOString();
        return structuredClone(party);
      });
    },

    async join({ guildId, nameOrId, userId }) {
      return repository.transact((parties) => {
        const party = requireParty(parties, guildId, nameOrId);
        if (party.members.includes(userId)) throw new PartyError('ALREADY_MEMBER', 'Você já está nessa party.');
        if (!party.invites.includes(userId)) throw new PartyError('NOT_INVITED', 'Você precisa de um convite para entrar.');
        party.invites = party.invites.filter((id) => id !== userId);
        party.members.push(userId);
        party.updatedAt = now().toISOString();
        return structuredClone(party);
      });
    },

    async leave({ guildId, nameOrId, userId }) {
      return repository.transact((parties) => {
        const party = requireParty(parties, guildId, nameOrId);
        if (!party.members.includes(userId)) throw new PartyError('NOT_MEMBER', 'Você não pertence a essa party.');
        if (party.captainId === userId) {
          throw new PartyError('CAPTAIN_CANNOT_LEAVE', 'Transfira a capitania ou desfaça a party antes de sair.');
        }
        party.members = party.members.filter((id) => id !== userId);
        party.updatedAt = now().toISOString();
        return structuredClone(party);
      });
    },

    async disband({ guildId, nameOrId, captainId }) {
      return repository.transact((parties) => {
        const party = requireParty(parties, guildId, nameOrId);
        requireCaptain(party, captainId);
        delete parties[party.id];
        return structuredClone(party);
      });
    },

    async setCaptain({ guildId, nameOrId, captainId, userId }) {
      return repository.transact((parties) => {
        const party = requireParty(parties, guildId, nameOrId);
        requireCaptain(party, captainId);
        if (!party.members.includes(userId)) throw new PartyError('NOT_MEMBER', 'O novo capitão precisa pertencer à party.');
        party.captainId = userId;
        party.updatedAt = now().toISOString();
        return structuredClone(party);
      });
    },

    async kick({ guildId, nameOrId, captainId, userId }) {
      return repository.transact((parties) => {
        const party = requireParty(parties, guildId, nameOrId);
        requireCaptain(party, captainId);
        if (userId === captainId) throw new PartyError('CANNOT_KICK_CAPTAIN', 'O capitão não pode expulsar a si mesmo.');
        if (!party.members.includes(userId)) throw new PartyError('NOT_MEMBER', 'Esse jogador não pertence à party.');
        party.members = party.members.filter((id) => id !== userId);
        party.updatedAt = now().toISOString();
        return structuredClone(party);
      });
    },

    async clear({ guildId, nameOrId, captainId }) {
      return repository.transact((parties) => {
        const party = requireParty(parties, guildId, nameOrId);
        requireCaptain(party, captainId);
        party.members = [captainId];
        party.invites = [];
        party.updatedAt = now().toISOString();
        return structuredClone(party);
      });
    },
  });
}

export const partyService = createPartyService();
