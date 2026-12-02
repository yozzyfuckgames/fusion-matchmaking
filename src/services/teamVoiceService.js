import { ChannelType, OverwriteType, PermissionFlagsBits } from 'discord.js';

import { draftService } from '../matches/draftService.js';
import { configStore } from '../storage/configStore.js';
import { matchStore } from '../storage/matchStore.js';

export function teamVoiceLimit(match) {
  return Math.max(1, Math.min(5, Math.floor(Number(match.requiredPlayers ?? match.players?.length ?? 2) / 2)));
}

export async function createTeamVoiceChannels(guild, match) {
  const config = await configStore.get();
  const playersPerTeam = teamVoiceLimit(match);
  const create = async (teamName, members) => guild.channels.create({
    name: `${teamName} - ${match.id}`,
    type: ChannelType.GuildVoice,
    parent: config.matchCategoryId ?? undefined,
    userLimit: playersPerTeam,
    permissionOverwrites: [
      { id: guild.roles.everyone.id, type: OverwriteType.Role, deny: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] },
      ...members.map((id) => ({ id, type: OverwriteType.Member, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] })),
    ],
  });
  const created = [];
  try {
    created.push(await create('Time 1', match.teams.team1));
    created.push(await create('Time 2', match.teams.team2));
    await draftService.setVoiceChannels(match.id, { team1: created[0].id, team2: created[1].id });
    return created;
  } catch (error) {
    await Promise.allSettled(created.map((channel) => channel.delete('Rollback de criação incompleta')));
    throw error;
  }
}

export async function movePlayersToTeamVoice(guild, match, matches = matchStore) {
  if (!match?.voiceChannels?.team1 || !match?.voiceChannels?.team2) {
    return { moved: [], alreadyCorrect: [], notInVoice: [...(match?.players ?? [])], failed: [] };
  }
  const completed = new Set(match.voiceMovedPlayerIds ?? []);
  const result = { moved: [], alreadyCorrect: [], notInVoice: [], failed: [] };
  for (const teamKey of ['team1', 'team2']) {
    const destinationId = match.voiceChannels[teamKey];
    const destination = await guild.channels.fetch(destinationId).catch(() => null);
    if (!destination?.isVoiceBased()) {
      result.failed.push(...match.teams[teamKey]);
      continue;
    }
    for (const playerId of match.teams[teamKey]) {
      if (completed.has(playerId)) continue;
      const member = await guild.members.fetch(playerId).catch(() => null);
      if (!member?.voice?.channelId) {
        result.notInVoice.push(playerId);
        continue;
      }
      if (member.voice.channelId === destinationId) {
        result.alreadyCorrect.push(playerId);
        completed.add(playerId);
        continue;
      }
      try {
        await member.voice.setChannel(destination, `Início da partida ${match.id}`);
        result.moved.push(playerId);
        completed.add(playerId);
      } catch {
        result.failed.push(playerId);
      }
    }
  }
  if (completed.size !== (match.voiceMovedPlayerIds ?? []).length) {
    await matches.update(match.id, (current) => ({
      ...current,
      voiceMovedPlayerIds: [...completed],
      voiceMoveLastAt: new Date().toISOString(),
    }));
  }
  return result;
}

export async function deleteTeamVoiceChannels(guild, match) {
  const ids = [...Object.values(match.voiceChannels ?? {}), match.subVoiceChannelId].filter(Boolean);
  await Promise.allSettled(ids.map(async (id) => (await guild.channels.fetch(id))?.delete('Partida encerrada')));
}

export async function createSubVoiceChannel(guild, match, missingName) {
  if (match.subVoiceChannelId) return guild.channels.fetch(match.subVoiceChannelId).catch(() => null);
  const config = await configStore.get();
  const delayMinutes = config.substitution?.delayMinutes ?? 5;
  const channel = await guild.channels.create({
    name: `SUB ABERTO - ${match.id}`,
    type: ChannelType.GuildVoice,
    parent: config.matchCategoryId,
    permissionOverwrites: [{ id: guild.roles.everyone.id, type: OverwriteType.Role, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect] }],
  });
  match.subVoiceChannelId = channel.id;
  match.subRequest = { missingName, openedAt: new Date().toISOString() };
  await matchStore.save(match);
  if (match.matchRoomChannelId) {
    const room = await guild.channels.fetch(match.matchRoomChannelId).catch(() => null);
    await room?.send(`**${missingName}** não voltou em ${delayMinutes} minuto(s). A call ${channel} está aberta para substitutos.`);
  }
  return channel;
}
