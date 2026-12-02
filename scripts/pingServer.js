import 'dotenv/config';

import { gameServerService } from '../src/services/gameServerService.js';

try {
  const result = await gameServerService.ping();
  console.log(`[Mix Discord] Bot -> plugin -> bot: ${result.response}`);
} catch (error) {
  console.error(`[Mix Discord] Teste RCON falhou: ${error.message}`);
  process.exitCode = 1;
}
