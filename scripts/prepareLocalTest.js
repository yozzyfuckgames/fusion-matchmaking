import 'dotenv/config';

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { configStore } from '../src/storage/configStore.js';

const gameRoot = process.env.CSGO_GAME_ROOT?.trim()
  || 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\csgo legacy';
const config = await configStore.get();
const rconPassword = config.gameServer?.rconPassword
  || process.env.CSGO_RCON_PASSWORD
  || process.env.CSS_RCON_PASSWORD;

if (!rconPassword || /["\r\n\0]/.test(rconPassword)) {
  throw new Error('Configure uma senha RCON válida no bot antes do teste local.');
}

await configStore.update((current) => ({
  ...current,
  gameServer: {
    ...(current.gameServer ?? {}),
    host: '127.0.0.1',
    port: 27015,
    publicAddress: '127.0.0.1:27015',
    rconPassword,
  },
}));

const cfgDirectory = path.join(gameRoot, 'csgo', 'cfg');
await mkdir(cfgDirectory, { recursive: true });
await writeFile(
  path.join(cfgDirectory, 'server_mix_private.cfg'),
  `rcon_password "${rconPassword}"\n`,
  { encoding: 'utf8', mode: 0o600 },
);

console.log('[Mix Discord] Teste local configurado em 127.0.0.1:27015; senha RCON preservada.');
