import net from 'node:net';

export const RCON_PACKET_TYPE = Object.freeze({
  RESPONSE_VALUE: 0,
  EXEC_COMMAND: 2,
  AUTH_RESPONSE: 2,
  AUTH: 3,
});

const MIN_PACKET_SIZE = 10;
const MAX_PACKET_SIZE = 1024 * 1024;

function assertPacketText(value, fieldName) {
  if (typeof value !== 'string' || value.includes('\0')) {
    throw new TypeError(`${fieldName} deve ser uma string sem bytes nulos.`);
  }
}

export function encodeRconPacket(id, type, body = '') {
  assertPacketText(body, 'body');

  const bodyBuffer = Buffer.from(body, 'utf8');
  const packetSize = 4 + 4 + bodyBuffer.length + 2;
  const packet = Buffer.alloc(packetSize + 4);

  packet.writeInt32LE(packetSize, 0);
  packet.writeInt32LE(id, 4);
  packet.writeInt32LE(type, 8);
  bodyBuffer.copy(packet, 12);

  return packet;
}

export function decodeRconPackets(input) {
  let offset = 0;
  const packets = [];

  while (input.length - offset >= 4) {
    const packetSize = input.readInt32LE(offset);

    if (packetSize < MIN_PACKET_SIZE || packetSize > MAX_PACKET_SIZE) {
      throw new Error(`Tamanho de pacote RCON inválido: ${packetSize}.`);
    }

    const totalSize = packetSize + 4;
    if (input.length - offset < totalSize) {
      break;
    }

    const packetEnd = offset + totalSize;
    if (input[packetEnd - 2] !== 0 || input[packetEnd - 1] !== 0) {
      throw new Error('Pacote RCON sem os terminadores obrigatórios.');
    }

    packets.push({
      id: input.readInt32LE(offset + 4),
      type: input.readInt32LE(offset + 8),
      body: input.toString('utf8', offset + 12, packetEnd - 2),
    });

    offset = packetEnd;
  }

  return {
    packets,
    remaining: input.subarray(offset),
  };
}

export function executeRconCommand({
  host,
  port,
  password,
  command,
  timeoutMs = 5000,
}) {
  assertPacketText(host, 'host');
  assertPacketText(password, 'password');
  assertPacketText(command, 'command');

  if (!host.trim()) {
    throw new TypeError('O host RCON não pode ficar vazio.');
  }

  if (!password) {
    throw new TypeError('A senha RCON não pode ficar vazia.');
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new TypeError('A porta RCON deve estar entre 1 e 65535.');
  }

  if (!command.trim() || /[\r\n]/.test(command)) {
    throw new TypeError('O comando RCON não pode estar vazio nem conter quebras de linha.');
  }

  if (!Number.isInteger(timeoutMs) || timeoutMs < 100) {
    throw new TypeError('O timeout RCON deve ser um inteiro de pelo menos 100 ms.');
  }

  const authId = 1;
  const commandId = 2;
  const terminatorId = 3;

  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let buffer = Buffer.alloc(0);
    let authenticated = false;
    let settled = false;
    const responseParts = [];

    const timeout = setTimeout(() => {
      finish(new Error(`Tempo limite de ${timeoutMs} ms excedido ao aguardar o servidor RCON.`));
    }, timeoutMs);

    function finish(error, response = '') {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timeout);
      socket.destroy();

      if (error) {
        reject(error);
      } else {
        resolve(response);
      }
    }

    socket.setNoDelay(true);

    socket.once('connect', () => {
      socket.write(encodeRconPacket(authId, RCON_PACKET_TYPE.AUTH, password));
    });

    socket.on('data', (chunk) => {
      try {
        buffer = Buffer.concat([buffer, chunk]);
        const decoded = decodeRconPackets(buffer);
        buffer = decoded.remaining;

        for (const packet of decoded.packets) {
          if (!authenticated && packet.type === RCON_PACKET_TYPE.AUTH_RESPONSE) {
            if (packet.id === -1) {
              finish(new Error('Autenticação RCON recusada pelo servidor.'));
              return;
            }

            if (packet.id === authId) {
              authenticated = true;
              socket.write(
                encodeRconPacket(commandId, RCON_PACKET_TYPE.EXEC_COMMAND, command),
              );
              socket.write(
                encodeRconPacket(terminatorId, RCON_PACKET_TYPE.RESPONSE_VALUE, ''),
              );
            }

            continue;
          }

          if (authenticated && packet.type === RCON_PACKET_TYPE.RESPONSE_VALUE) {
            if (packet.id === commandId) {
              responseParts.push(packet.body);
            } else if (packet.id === terminatorId) {
              finish(null, responseParts.join(''));
              return;
            }
          }
        }
      } catch (error) {
        finish(error);
      }
    });

    socket.once('error', (error) => {
      finish(new Error(`Falha na conexão RCON: ${error.message}`, { cause: error }));
    });

    socket.once('close', () => {
      if (!settled) {
        finish(new Error('O servidor encerrou a conexão RCON antes de responder.'));
      }
    });
  });
}
