import { access, readdir, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, OverwriteType, PermissionFlagsBits } from 'discord.js';
import { configStore } from '../storage/configStore.js';
import { matchStore } from '../storage/matchStore.js';
import { playerStore } from '../storage/playerStore.js';
import { mixEmbed, MIX_COLORS, stateLabel } from '../ui/theme.js';
import { buildFormatVoteMessage } from '../interactions/formatVoteView.js';
import { buildServerTypeVoteMessage } from '../interactions/serverTypeVoteView.js';
import { republishPredictionPanel } from './matchPredictionService.js';
import { gameServerService } from './gameServerService.js';
import { resultMapImage } from './mapImageService.js';

const gameRoot = process.env.CSGO_GAME_ROOT?.trim()
  || process.env.CSS_GAME_ROOT?.trim()
  || 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\csgo legacy';

export function connectionCommand(password, address) {
  return `password ${password}; connect ${address}`;
}

export async function createMatchRoom(guild, match) {
  const mode = match.mode ?? `${(match.requiredPlayers ?? match.players.length) / 2}v${(match.requiredPlayers ?? match.players.length) / 2}`;
  if (match.matchRoomChannelId) {
    const existing = await guild.channels.fetch(match.matchRoomChannelId).catch(() => null);
    if (existing?.isTextBased()) {
      const summary = match.captains?.length === 2
        ? { embeds: [mixEmbed({ color: MIX_COLORS.primary, title: `${match.id} · Sala da partida` })
          .setDescription(`Modo: **${mode}**\nFormato: **${match.format ?? 'em votação'}**\nServidor: **${match.serverType === 'FPS' ? 'FPS' : 'Normal'}**\nStatus: ${stateLabel(match.state)}`)
          .addFields(
            { name: 'Time 1 · CT no knife', value: match.teams.team1.map((id) => `<@${id}>`).join('\n') || 'Aguardando definição.', inline: true },
            { name: 'Time 2 · TR no knife', value: match.teams.team2.map((id) => `<@${id}>`).join('\n') || 'Aguardando definição.', inline: true },
          )] }
        : { embeds: [mixEmbed({ color: MIX_COLORS.primary, title: `${match.id} · Sala da partida` })
          .setDescription(`Modo: **${mode}** · Formato: **MD1**\nA votação do tipo de servidor será realizada neste canal.`)
          .addFields({ name: 'Jogadores', value: match.players.map((id) => `<@${id}>`).join('\n') })] };
      const oldSummary = match.roomSummaryMessageId
        ? await existing.messages.fetch(match.roomSummaryMessageId).catch(() => null)
        : null;
      if (oldSummary) await oldSummary.edit(summary);
      return existing;
    }
  }
  const config = await configStore.get();
  if (!config.matchCategoryId) throw new Error('A categoria de partidas não foi configurada em /configurarmix.');
  const channel = await guild.channels.create({
    name: `partida-${match.id.toLowerCase()}`,
    type: ChannelType.GuildText,
    parent: config.matchCategoryId,
    permissionOverwrites: [
      { id: guild.roles.everyone.id, type: OverwriteType.Role, deny: [PermissionFlagsBits.ViewChannel] },
      ...match.players.map((id) => ({ id, type: OverwriteType.Member, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] })),
    ],
  });
  match.matchRoomChannelId = channel.id;
  const summary = await channel.send({ embeds: [mixEmbed({ color: MIX_COLORS.primary, title: `${match.id} · Sala da partida` })
    .setDescription(`Modo: **${mode}** · Formato: **MD1**\nA votação do tipo de servidor será realizada neste canal.`)
    .addFields({ name: 'Jogadores', value: match.players.map((id) => `<@${id}>`).join('\n') })] });
  match.roomSummaryMessageId = summary.id;
  const current = await matchStore.get(match.id);
  await matchStore.save({ ...current, ...match, voiceChannels: current?.voiceChannels ?? match.voiceChannels });
  await republishPredictionPanel(guild.client, match.id);
  return channel;
}

export async function publishFormatVotePanel(client, match) {
  if (!match.matchRoomChannelId) throw new Error('A sala da partida não foi criada para a votação inicial.');
  const channel = await client.channels.fetch(match.matchRoomChannelId);
  if (!channel?.isTextBased()) throw new Error('A sala da partida não aceita mensagens.');
  const payload = match.state === 'SERVER_TYPE_VOTE' ? buildServerTypeVoteMessage(match) : buildFormatVoteMessage(match);
  const message = await channel.send(payload);
  await matchStore.update(match.id, (current) => ({ ...current, formatVoteMessageId: message.id }));
  return message;
}

export async function publishMatchReady(client, match) {
  if (!match.matchRoomChannelId) throw new Error('A sala da partida não foi criada para publicar o servidor.');
  const channel = await client.channels.fetch(match.matchRoomChannelId);
  const address = match.server?.publicAddress
    ?? await (match.server?.serverId ? gameServerService.forServer(match.server.serverId) : gameServerService).publicAddress();
  if (!channel?.isTextBased()) throw new Error('A sala da partida não aceita as credenciais do servidor.');
  const deadline = Math.floor(Date.parse(match.joinDeadlineAt) / 1000);
  const mode = match.mode ?? `${match.requiredPlayers / 2}v${match.requiredPlayers / 2}`;
  const team1 = match.teams.team1.map((id) => `<@${id}>`).join(', ') || 'não definido';
  const team2 = match.teams.team2.map((id) => `<@${id}>`).join(', ') || 'não definido';
  const content = `**Servidor liberado · ${mode}**\nIP: \`${address}\`\nSenha: \`${match.server.password}\`\nMapa: **${match.maps[0].displayName}**\nJogadores necessários: **${match.requiredPlayers}**\n\n**Copie no console do CS:GO:**\n\`\`\`\n${connectionCommand(match.server.password, address)}\n\`\`\`\n\n**Lados antes do round-faca**\nTime 1 · **CT**: ${team1}\nTime 2 · **TR**: ${team2}\nEntre no lado indicado e confirme o ready. O vencedor do round-faca poderá usar \`.stay\`/\`!stay\`/\`/stay\` para ficar ou \`.swap\`/\`!swap\`/\`/swap\` para trocar.\n\nUse \`.r\`, \`.ready\` ou \`.pronto\`. O warmup dura até **10 minutos**. Prazo: <t:${deadline}:R>.`;
  const components = [new ActionRowBuilder().addComponents(new ButtonBuilder()
    .setCustomId(`matchconnect:show:${match.id}`).setLabel('Mostrar comando de conexão').setEmoji('🎮').setStyle(ButtonStyle.Primary))];
  await channel.send({ content, components });
}

export async function updateLiveMatchPanel(client, match, status) {
  if (!match.matchRoomChannelId || !['WAITING_PLAYERS', 'KNIFE', 'LIVE', 'DISCONNECTED', 'SUB_REQUIRED', 'MAP_FINISHED', 'FORFEIT'].includes(status?.state)) return;
  const signature = JSON.stringify(['simple-v2', status.state, status.team1Score, status.team2Score, status.ready, status.active, status.expected]);
  if (match.livePanelSignature === signature) return;
  const channel = await client.channels.fetch(match.matchRoomChannelId).catch(() => null);
  if (!channel?.isTextBased()) return;
  const profileEntries = await Promise.all(match.players.map(async (id) => [id, await playerStore.get(id)]));
  const profiles = new Map(profileEntries);
  const targetServer = match.server?.serverId ? gameServerService.forServer(match.server.serverId) : gameServerService;
  const serverStats = await targetServer.getMatchStats().catch(() => ({ players: [] }));
  const statsByName = new Map(serverStats.players.map((entry) => [entry.displayName.toLocaleLowerCase('pt-BR'), entry]));
  const average = (ids) => Math.round(ids.reduce((sum, id) => sum + Number(profiles.get(id)?.mmr ?? 1000), 0) / Math.max(1, ids.length));
  const teamText = (ids) => ids.map((id, index) => {
    const profile = profiles.get(id);
    const stats = statsByName.get(profile?.displayName?.toLocaleLowerCase('pt-BR'));
    const kills = stats?.kills ?? 0; const deaths = stats?.deaths ?? 0;
    const kd = (kills / Math.max(1, deaths)).toFixed(2);
    return `${index + 1}. <@${id}> — ${kills}/${deaths} · ${kd} K/D`;
  }).join('\n') || 'Sem jogadores.';
  const gameMap = match.maps?.[match.mapResults?.length ?? 0]?.displayName ?? match.server?.gameMapName ?? 'Mapa não definido';
  const embed = new EmbedBuilder().setColor(status.state === 'LIVE' ? 0x2ecc71 : 0xf1c40f)
    .setTitle(`${match.id} · ${match.mode ?? `${match.requiredPlayers / 2}v${match.requiredPlayers / 2}`} · ${gameMap}`)
    .setDescription(`Status: **${stateLabel(status.state)}**\nPlacar: **Time 1 ${status.team1Score ?? 0} - ${status.team2Score ?? 0} Time 2**`)
    .addFields(
      { name: `Time 1 · Média ${average(match.teams.team1)} ELO`, value: teamText(match.teams.team1) },
      { name: `Time 2 · Média ${average(match.teams.team2)} ELO`, value: teamText(match.teams.team2) },
      { name: 'Servidor', value: `Jogadores: ${status.active ?? 0}/${status.expected ?? match.requiredPlayers ?? 10}\nDemo: ${['LIVE', 'DISCONNECTED', 'SUB_REQUIRED'].includes(status.state) ? 'Gravando' : 'Preparando'}` },
    ).setTimestamp();
  let message = null;
  if (match.livePanelMessageId) message = await channel.messages.fetch(match.livePanelMessageId).catch(() => null);
  if (message) await message.edit({ embeds: [embed] });
  else { message = await channel.send({ embeds: [embed] }); match.livePanelMessageId = message.id; }
  match.livePanelSignature = signature;
  await matchStore.save(match);
}

export async function demoAttachments(matchId, config = {}, root = gameRoot, retries = 5) {
  if (config.demo?.enabled === false) return { files: [], names: [], manifests: [] };
  const directory = path.join(root, 'cstrike', config.demo?.directory ?? '');
  const expectedPrefix = `${config.demo?.prefix ?? 'MIX'}-${matchId}`.toUpperCase();
  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      const names = (await readdir(directory)).filter((name) => name.toUpperCase().startsWith(expectedPrefix) && name.toLowerCase().endsWith('.dem'));
      const files = [];
      const manifests = [];
      for (const name of names) {
        const file = path.join(directory, name); await access(file);
        const info = await stat(file);
        const hash = createHash('sha256');
        await new Promise((resolve, reject) => createReadStream(file).on('data', (chunk) => hash.update(chunk)).on('end', resolve).on('error', reject));
        manifests.push({ name, size: info.size, sha256: hash.digest('hex') });
        if (info.size <= 25 * 1024 * 1024) files.push(new AttachmentBuilder(file, { name }));
      }
      if (names.length || attempt === retries - 1) return { files, names, manifests };
    } catch {
      if (attempt === retries - 1) return { files: [], names: [], manifests: [] };
    }
    await delay(1000);
  }
  return { files: [], names: [], manifests: [] };
}

export async function publishMatchResult(client, matchId) {
  const match = await matchStore.get(matchId);
  if (!match || match.adminReviewPostedAt) return;
  const config = await configStore.get();
  if (!config.adminResultsChannelId) throw new Error('O canal administrativo de resultados não foi configurado.');
  const channel = await client.channels.fetch(config.adminResultsChannelId);
  const demos = await demoAttachments(match.id, config);
  match.demoManifest = demos.manifests;
  const maps = match.mapResults.map((result) => `${result.gameMapName}: **${result.team1Score}–${result.team2Score}**`).join('\n') || 'Sem placares registrados.';
  const winner = match.winner ? `Time ${match.winner}` : 'Empate';
  const kd = match.stats?.players?.map((player) => `${player.displayName}: ${player.kills}/${player.deaths}`).join('\n') || 'Sem estatísticas recebidas.';
  const embed = new EmbedBuilder().setColor(0xe67e22).setTitle(`${match.id} — Revisão administrativa`).setDescription(`Vencedor detectado: **${winner}**\n${maps}\n\nDefina os MVPs e corrija o vencedor, se necessário. Depois use \`/resultado publicar\`.`).addFields(
    { name: 'Kills / Mortes', value: kd.slice(0, 1024) },
    { name: 'Demos', value: demos.manifests.length ? demos.manifests.map((demo) => `${demo.name} · ${demo.size} bytes · SHA-256 ${demo.sha256}`).join('\n').slice(0, 1024) : 'Nenhuma demo localizada.' },
  );
  await channel.send({ embeds: [embed], files: demos.files });
  match.adminReviewPostedAt = new Date().toISOString();
  await matchStore.save(match);
  await republishPredictionPanel(client, matchId);
}

function signed(value) { return `${value >= 0 ? '+' : ''}${value}`; }

export function buildPublicResultEmbed(match, profiles, { mapThumbnailUrl } = {}) {
  const statsById = new Map((match.stats?.players ?? []).filter((player) => player.discordId).map((player) => [player.discordId, player]));
  const lineFor = (id, index, teamNumber) => {
    const profile = profiles[id] ?? {};
    const stats = statsById.get(id) ?? {};
    const history = profile.mmrHistory?.find((item) => item.matchId === match.id);
    const kills = Number(stats.kills ?? 0);
    const deaths = Number(stats.deaths ?? 0);
    const kd = (kills / Math.max(1, deaths)).toFixed(2);
    const change = Number(history?.ratingChange ?? 0);
    const elo = Number(history?.ratingAfter ?? profile.mmr ?? 1000);
    const resultIcon = match.winner === teamNumber ? '✅' : match.winner ? '❌' : '➖';
    const mvpIcon = match.mvp?.match === id ? ' 🔥' : (match.mvp?.[`team${teamNumber}`] === id ? ' ⭐' : '');
    const name = String(profile.displayName ?? stats.displayName ?? id).slice(0, 24);
    return `${index + 1}. ${resultIcon} **${name}**${mvpIcon} → **${kills}/${deaths}** · KD ${kd} · **${signed(change)} pts** (${elo} ELO)`;
  };
  const teamLines = (teamNumber) => (match.teams?.[`team${teamNumber}`] ?? [])
    .map((id, index) => lineFor(id, index, teamNumber)).join('\n') || 'Sem jogadores.';
  const maps = match.mapResults?.map((map) => `${map.gameMapName}: **Time 1 ${map.team1Score}–${map.team2Score} Time 2**`).join('\n') || 'Resultado por rendição.';
  const winner = match.winner ? `Time ${match.winner}` : 'Empate';
  const mvp = match.mvp?.match ? `<@${match.mvp.match}>` : 'Não definido';
  const teamMvp = `Time 1: ${match.mvp?.team1 ? `<@${match.mvp.team1}>` : 'não definido'}\nTime 2: ${match.mvp?.team2 ? `<@${match.mvp.team2}>` : 'não definido'}`;
  const embed = mixEmbed({ color: match.winner === 1 ? MIX_COLORS.danger : MIX_COLORS.info, title: `🏆 ${match.id} · Resultado oficial` })
    .setDescription(`Vencedor: **${winner}**${match.forfeit ? ' · vitória por rendição' : ''}\n${maps}`)
    .addFields(
      { name: `Time 1${match.winner === 1 ? ' · 🏆 Vencedor' : ''}`, value: teamLines(1), inline: false },
      { name: `Time 2${match.winner === 2 ? ' · 🏆 Vencedor' : ''}`, value: teamLines(2), inline: false },
      { name: 'MVP da partida', value: mvp, inline: true },
      { name: 'MVP de cada time', value: teamMvp, inline: true },
      { name: 'Fair play', value: `Participou? Use \`/fairplay match:${match.id}\` para avaliar outro jogador.`, inline: false },
    );
  if (mapThumbnailUrl) embed.setThumbnail(mapThumbnailUrl);
  return embed;
}

export async function publishPublicResult(client, matchId) {
  const match = await matchStore.get(matchId);
  if (!match || match.state !== 'FINISHED') throw new Error('A partida não está finalizada.');
  const config = await configStore.get();
  if (!config.resultsChannelId) throw new Error('O canal público de resultados não foi configurado.');
  const profiles = Object.fromEntries(await Promise.all(match.players.map(async (id) => [id, await playerStore.get(id)])));
  const mapImage = await resultMapImage(match);
  const embed = buildPublicResultEmbed(match, profiles, { mapThumbnailUrl: mapImage?.thumbnailUrl });
  const channel = await client.channels.fetch(config.resultsChannelId);
  const demos = await demoAttachments(match.id, config);
  const files = [...demos.files, ...(mapImage ? [mapImage.attachment] : [])];
  match.demoManifest = demos.manifests;
  if (match.resultMessageId) {
    const message = await channel.messages.fetch(match.resultMessageId); await message.edit({ embeds: [embed], files, attachments: [] });
  } else {
    const message = await channel.send({ embeds: [embed], files }); match.resultMessageId = message.id;
  }
  if (match.matchRoomChannelId) {
    const room = await client.channels.fetch(match.matchRoomChannelId).catch(() => null);
    await room?.setName(`finalizada-${match.id.toLowerCase()}`).catch(() => undefined);
  }
  match.resultPublishedAt = new Date().toISOString(); await matchStore.save(match);
  return match;
}
