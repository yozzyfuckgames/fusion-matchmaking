import { createCanvas, loadImage } from '@napi-rs/canvas';

const COLORS = Object.freeze({
  background: '#0d0d0f', panel: '#17181c', row: '#292b31', rowAlt: '#24262b',
  text: '#f1f1f3', muted: '#b6b8c0', blue: '#5865f2', red: '#ed4245', gold: '#f1c40f',
});

function pointsFor(player) {
  return player.points ?? player.mmr ?? 0;
}

function winrateFor(player) {
  return player.matches ? Math.round(((player.wins ?? 0) / player.matches) * 100) : 0;
}

function shorten(ctx, text, maxWidth) {
  const value = String(text ?? 'Jogador');
  if (ctx.measureText(value).width <= maxWidth) return value;
  let result = value;
  while (result.length > 1 && ctx.measureText(`${result}…`).width > maxWidth) result = result.slice(0, -1);
  return `${result}…`;
}

function roundedRect(ctx, x, y, width, height, radius = 8) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fill();
}

function drawLabelValue(ctx, label, value, x, y, width) {
  ctx.fillStyle = COLORS.row;
  roundedRect(ctx, x, y, width, 82, 6);
  ctx.fillStyle = COLORS.muted;
  ctx.font = '600 15px Arial';
  ctx.fillText(label.toUpperCase(), x + 14, y + 24);
  ctx.fillStyle = COLORS.text;
  ctx.font = '700 28px Arial';
  ctx.fillText(String(value), x + 14, y + 60);
}

async function avatarImage(user) {
  if (!user?.displayAvatarURL) return null;
  try {
    const response = await fetch(user.displayAvatarURL({ extension: 'png', size: 128 }), { signal: AbortSignal.timeout(3000) });
    if (!response.ok) return null;
    return await loadImage(Buffer.from(await response.arrayBuffer()));
  } catch {
    return null;
  }
}

function drawAvatar(ctx, image, x, y, size, fallbackText = '?') {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.clip();
  if (image) {
    ctx.drawImage(image, x, y, size, size);
  } else {
    ctx.fillStyle = COLORS.blue;
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = COLORS.text;
    ctx.font = `700 ${Math.round(size * 0.45)}px Arial`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(fallbackText).slice(0, 1).toUpperCase(), x + size / 2, y + size / 2);
  }
  ctx.restore();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

function drawHistoryGraph(ctx, history, x, y, width, height, currentMmr) {
  ctx.fillStyle = COLORS.panel;
  roundedRect(ctx, x, y, width, height, 6);
  ctx.strokeStyle = '#33363d';
  ctx.lineWidth = 1;
  for (let index = 1; index < 4; index += 1) {
    const lineY = y + (height / 4) * index;
    ctx.beginPath(); ctx.moveTo(x + 12, lineY); ctx.lineTo(x + width - 12, lineY); ctx.stroke();
  }
  const values = history.slice(-10).map((entry) => entry.ratingAfter).filter(Number.isFinite);
  if (!values.length) values.push(currentMmr ?? 1000);
  if (values.length === 1) values.unshift(values[0]);
  const min = Math.min(...values) - 20;
  const max = Math.max(...values) + 20;
  ctx.strokeStyle = COLORS.red;
  ctx.lineWidth = 3;
  ctx.beginPath();
  values.forEach((value, index) => {
    const px = x + 15 + (index / (values.length - 1)) * (width - 30);
    const py = y + height - 15 - ((value - min) / Math.max(1, max - min)) * (height - 30);
    if (index === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.stroke();
}

export async function renderProfileCard(profile, user) {
  const placement = profile.placementProgress?.active;
  const canvas = createCanvas(900, 510);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = COLORS.background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = COLORS.red;
  ctx.fillRect(0, 0, 7, canvas.height);

  ctx.fillStyle = COLORS.panel;
  roundedRect(ctx, 24, 24, 852, 112, 8);
  const avatar = await avatarImage(user);
  drawAvatar(ctx, avatar, 44, 40, 80, profile.displayName);
  ctx.fillStyle = COLORS.text;
  ctx.font = '700 34px Arial';
  ctx.fillText(shorten(ctx, profile.displayName, 460), 144, 78);
  ctx.fillStyle = COLORS.muted;
  ctx.font = '500 18px Arial';
  ctx.fillText(placement ? `Partidas de colocação ${profile.placementProgress.played}/${profile.placementProgress.required}` : `${profile.rankName} • Level ${profile.level}`, 144, 108);
  ctx.fillStyle = COLORS.muted;
  ctx.font = '600 16px Arial';
  ctx.fillText('MMR', 700, 65);
  ctx.fillStyle = COLORS.text;
  ctx.font = '700 38px Arial';
  ctx.fillText(placement ? 'OCULTO' : String(profile.mmr), 700, 105);

  const cellWidth = 160;
  drawLabelValue(ctx, 'Posição', placement ? '--' : `#${profile.rank}`, 24, 154, cellWidth);
  drawLabelValue(ctx, 'Winrate', `${winrateFor(profile)}%`, 197, 154, cellWidth);
  drawLabelValue(ctx, 'Pontos', placement ? '--' : pointsFor(profile), 370, 154, cellWidth);
  drawLabelValue(ctx, 'Vitórias', profile.wins ?? 0, 543, 154, cellWidth);
  drawLabelValue(ctx, 'Derrotas', profile.losses ?? 0, 716, 154, cellWidth);

  const stats = profile.stats ?? {};
  const kd = stats.deaths ? (stats.kills / stats.deaths).toFixed(2) : (stats.kills ?? 0).toFixed?.(2) ?? '0.00';
  const adr = stats.rounds ? (stats.damage / stats.rounds).toFixed(1) : '0.0';
  ctx.fillStyle = COLORS.text;
  ctx.font = '700 18px Arial';
  ctx.fillText(`${placement ? `COLOCAÇÃO ${profile.placementProgress.played}/${profile.placementProgress.required}` : `PARTIDAS ${profile.matches ?? 0}`}   •   K/D ${kd}   •   ADR ${adr}`, 36, 276);
  ctx.fillStyle = COLORS.muted;
  ctx.font = '500 15px Arial';
  ctx.fillText(placement ? 'CLASSIFICAÇÃO AINDA NÃO REVELADA' : 'EVOLUÇÃO DO MMR NAS ÚLTIMAS PARTIDAS', 36, 310);
  if (placement) {
    ctx.fillStyle = COLORS.panel;
    roundedRect(ctx, 24, 326, 852, 158, 6);
    ctx.fillStyle = COLORS.text;
    ctx.font = '700 26px Arial';
    ctx.fillText(`Complete mais ${profile.placementProgress.required - profile.placementProgress.played} partida(s) para revelar seu Level.`, 52, 400);
    ctx.fillStyle = COLORS.muted;
    ctx.font = '500 17px Arial';
    ctx.fillText('O ELO permanece oculto durante as 10 partidas de colocação.', 52, 435);
  } else drawHistoryGraph(ctx, profile.mmrHistory ?? [], 24, 326, 852, 158, profile.mmr);
  return canvas.toBuffer('image/png');
}

export async function renderLeaderboardCard(board, usersById = new Map()) {
  const rowHeight = 54;
  const canvas = createCanvas(900, 112 + Math.max(1, board.players.length) * rowHeight);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = COLORS.background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = COLORS.red;
  ctx.fillRect(0, 0, 7, canvas.height);
  ctx.fillStyle = '#3498db';
  ctx.font = '700 23px Arial';
  ctx.fillText('MIX ELO Classificação', 26, 38);
  ctx.fillStyle = COLORS.muted;
  ctx.font = '500 14px Arial';
  ctx.fillText(`${board.total} jogadores • Página ${board.page + 1}/${board.pageCount}`, 26, 63);
  ctx.textAlign = 'right';
  ctx.fillText('ELO   (V-D)', 868, 63);
  ctx.textAlign = 'left';

  const avatars = await Promise.all(board.players.map((player) => avatarImage(usersById.get(player.discordId))));
  board.players.forEach((player, index) => {
    const y = 78 + index * rowHeight;
    ctx.fillStyle = index % 2 ? COLORS.rowAlt : COLORS.row;
    roundedRect(ctx, 24, y, 852, 46, 5);
    ctx.fillStyle = player.rank === 1 ? COLORS.gold : player.rank === 2 ? '#c5c7ca' : player.rank === 3 ? '#cd7f32' : COLORS.blue;
    ctx.fillRect(24, y, 8, 46);
    ctx.fillStyle = COLORS.text;
    ctx.font = '700 20px Arial';
    ctx.textAlign = 'right';
    ctx.fillText(`${player.rank}.`, 66, y + 31);
    ctx.textAlign = 'left';
    drawAvatar(ctx, avatars[index], 76, y + 6, 34, player.displayName);
    ctx.fillStyle = COLORS.text;
    ctx.font = '600 20px Arial';
    ctx.fillText(shorten(ctx, player.displayName, 410), 122, y + 30);
    const kills = Number(player.stats?.kills ?? 0); const deaths = Number(player.stats?.deaths ?? 0); const assists = Number(player.stats?.assists ?? 0);
    const kd = deaths > 0 ? (kills / deaths).toFixed(2) : kills.toFixed(2);
    ctx.fillStyle = COLORS.muted;
    ctx.font = '500 14px Arial';
    ctx.fillText(`K/D/A ${kills}/${deaths}/${assists} • KD ${kd}`, 520, y + 29);
    ctx.fillStyle = COLORS.text;
    ctx.font = '600 19px Arial';
    ctx.textAlign = 'right';
    ctx.fillText(`${player.mmr}   (${player.wins ?? 0}-${player.losses ?? 0})`, 858, y + 30);
    ctx.textAlign = 'left';
  });
  if (!board.players.length) {
    ctx.fillStyle = COLORS.muted;
    ctx.font = '500 20px Arial';
    ctx.fillText('Nenhum jogador classificado.', 32, 108);
  }
  return canvas.toBuffer('image/png');
}
