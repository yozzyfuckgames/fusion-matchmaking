import { PermissionFlagsBits } from 'discord.js';
import { configStore } from '../storage/configStore.js';
import { playerStore } from '../storage/playerStore.js';
import { faceitLevelForElo } from '../stats/faceitLevels.js';
import { isPlacementActive } from '../stats/placements.js';

export const LEVEL_ROLE_COLORS = Object.freeze([
  0xb3b3b3, 0x2ecc40, 0x2ecc40, 0xffc800, 0xffc800,
  0xffc800, 0xff6309, 0xff6309, 0xff6309, 0xfe1f00,
]);

export async function ensureLevelRoles(guild) {
  const me = await guild.members.fetchMe();
  if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) throw new Error('O bot precisa da permissão Gerenciar Cargos para criar os Levels.');
  const roles = {};
  for (let level = 1; level <= 10; level += 1) {
    let role = guild.roles.cache.find((candidate) => candidate.name === `Level ${level}` && !candidate.managed);
    role ??= await guild.roles.create({ name: `Level ${level}`, colors: { primaryColor: LEVEL_ROLE_COLORS[level - 1] }, reason: 'Cargos automáticos MIX' });
    if (role.color !== LEVEL_ROLE_COLORS[level - 1]) await role.setColor(LEVEL_ROLE_COLORS[level - 1], 'Padronização MIX');
    roles[level] = role.id;
  }
  await configStore.update((config) => ({ ...config, levelRoleIds: roles }));
  return roles;
}

export async function syncMemberLevelRole(guild, discordId, roles = null) {
  const profile = await playerStore.get(discordId);
  if (!profile) return null;
  const configured = roles ?? (await configStore.get()).levelRoleIds;
  if (!configured) return null;
  const member = await guild.members.fetch(discordId).catch(() => null);
  if (!member) return null;
  if (isPlacementActive(profile)) {
    const placementRemove = Object.values(configured).filter((id) => member.roles.cache.has(id));
    if (placementRemove.length) await member.roles.remove(placementRemove, 'Jogador em partidas de colocação MIX');
    return null;
  }
  const target = configured[faceitLevelForElo(profile.mmr)];
  const remove = Object.values(configured).filter((id) => id !== target && member.roles.cache.has(id));
  if (remove.length) await member.roles.remove(remove, 'Sincronização de Level MIX');
  if (target && !member.roles.cache.has(target)) await member.roles.add(target, 'Sincronização de Level MIX');
  return target;
}

export async function syncAllLevelRoles(guild) {
  const roles = await ensureLevelRoles(guild);
  const players = await playerStore.getAll();
  await Promise.allSettled(players.map((player) => syncMemberLevelRole(guild, player.discordId, roles)));
  return roles;
}
