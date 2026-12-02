import { randomBytes } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';

const envUrl = new URL('../.env', import.meta.url);
const temporaryUrl = new URL('../.env.tmp', import.meta.url);
const key = 'CSS_DEFAULT_SERVER_PASSWORD';
const current = await readFile(envUrl, 'utf8').catch(() => '');
const password = randomBytes(12).toString('base64url');
const line = `${key}=${password}`;
const next = new RegExp(`^${key}=.*$`, 'm').test(current)
  ? current.replace(new RegExp(`^${key}=.*$`, 'm'), line)
  : `${current.trimEnd()}${current ? '\n' : ''}${line}\n`;

await writeFile(temporaryUrl, next, { encoding: 'utf8', mode: 0o600 });
await rename(temporaryUrl, envUrl);
console.log('Senha padrão segura configurada no .env (valor oculto).');
