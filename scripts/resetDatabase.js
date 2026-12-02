import 'dotenv/config';

import { randomBytes } from 'node:crypto';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const botRoot = path.resolve(import.meta.dirname, '..');
const dataRoot = path.join(botRoot, 'data');
const emptyStores = ['players.json', 'queues.json', 'parties.json', 'punishments.json', 'reports.json', 'logs.json'];

await Promise.all(emptyStores.map((name) => writeFile(path.join(dataRoot, name), '{}\n', 'utf8')));

for (const directoryName of ['matches', 'runtime']) {
  const directory = path.join(dataRoot, directoryName);
  await mkdir(directory, { recursive: true });
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    await rm(path.join(directory, entry.name), { recursive: true, force: true });
  }
}

const configPath = path.join(dataRoot, 'config.json');
const config = JSON.parse(await import('node:fs/promises').then(({ readFile }) => readFile(configPath, 'utf8')));
const rconPassword = randomBytes(24).toString('hex');
config.matchSequence = 0;
config.maintenance = { enabled: false, reason: null };
config.activeSeason = { id: 'SEASON-1', name: 'Temporada 1' };
config.gameServer = { ...(config.gameServer ?? {}), rconPassword };
await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');

const gameRoot = process.env.CSGO_GAME_ROOT?.trim()
  || 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\csgo legacy';
const privateCfg = path.join(gameRoot, 'csgo', 'cfg', 'server_mix_private.cfg');
await mkdir(path.dirname(privateCfg), { recursive: true });
await writeFile(privateCfg, `rcon_password "${rconPassword}"\n`, { encoding: 'utf8', mode: 0o600 });

console.log('[Mix Discord] Banco limpo; configurações preservadas; sequência reiniciada; RCON rotacionada.');
