import { access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AttachmentBuilder } from 'discord.js';

const mapImagesDirectory = fileURLToPath(new URL('../../assets/maps/', import.meta.url));
const safeMapName = /^[a-z0-9_]+$/i;

export function resultMapName(match) {
  return match.mapResults?.[0]?.gameMapName
    ?? match.maps?.[0]?.gameMapName
    ?? match.server?.gameMapName
    ?? null;
}

export async function resultMapImage(match) {
  const gameMapName = resultMapName(match);
  if (!gameMapName || !safeMapName.test(gameMapName)) return null;

  const filePath = path.join(mapImagesDirectory, `${gameMapName.toLowerCase()}.jpg`);
  try {
    await access(filePath);
  } catch {
    return null;
  }

  const attachmentName = `map-${gameMapName.toLowerCase()}.jpg`;
  return {
    attachment: new AttachmentBuilder(filePath, { name: attachmentName }),
    thumbnailUrl: `attachment://${attachmentName}`,
  };
}
