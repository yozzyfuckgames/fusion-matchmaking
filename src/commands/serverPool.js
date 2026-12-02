import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

import { serverPoolService } from '../services/serverPoolService.js';

const adminPermission = PermissionFlagsBits.Administrator;

function hidden(content) { return { content, ephemeral: true }; }

export const addServerCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('adicionarservidor').setDescription('Adiciona um servidor ao pool de partidas.').setDefaultMemberPermissions(adminPermission)
    .addStringOption((option) => option.setName('nome').setDescription('Nome do servidor.').setRequired(true).setMaxLength(50))
    .addStringOption((option) => option.setName('ip').setDescription('IP ou host do RCON.').setRequired(true).setMaxLength(253))
    .addIntegerOption((option) => option.setName('porta').setDescription('Porta do servidor.').setRequired(true).setMinValue(1).setMaxValue(65535))
    .addStringOption((option) => option.setName('rcon').setDescription('Senha RCON.').setRequired(true).setMaxLength(128))
    .addStringOption((option) => option.setName('endereco').setDescription('IP:porta exibido aos jogadores.').setRequired(true).setMaxLength(128))
    .addStringOption((option) => option.setName('senhapadrao').setDescription('Senha usada fora das partidas.').setRequired(true).setMinLength(8).setMaxLength(32))
    .addStringOption((option) => option.setName('tipo').setDescription('Tipo usado na votação.').setRequired(true).addChoices({ name: 'Normal', value: 'NORMAL' }, { name: 'FPS', value: 'FPS' })),
  async execute(interaction) {
    const server = await serverPoolService.add({
      name: interaction.options.getString('nome', true), host: interaction.options.getString('ip', true),
      port: interaction.options.getInteger('porta', true), rconPassword: interaction.options.getString('rcon', true),
      publicAddress: interaction.options.getString('endereco', true), defaultPassword: interaction.options.getString('senhapadrao', true), type: interaction.options.getString('tipo', true),
    });
    await interaction.reply(hidden(`Servidor **${server.name}** adicionado com ID \`${server.id}\`. Use \`/testarservidor\` para validar o RCON.`));
  },
});

export const editServerCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('editarservidor').setDescription('Edita um servidor adicional do pool.').setDefaultMemberPermissions(adminPermission)
    .addStringOption((option) => option.setName('id').setDescription('ID mostrado em /listarservidores.').setRequired(true))
    .addStringOption((option) => option.setName('nome').setDescription('Novo nome.').setMaxLength(50))
    .addStringOption((option) => option.setName('ip').setDescription('Novo IP ou host.').setMaxLength(253))
    .addIntegerOption((option) => option.setName('porta').setDescription('Nova porta.').setMinValue(1).setMaxValue(65535))
    .addStringOption((option) => option.setName('rcon').setDescription('Nova senha RCON.').setMaxLength(128))
    .addStringOption((option) => option.setName('endereco').setDescription('Novo endereço público.').setMaxLength(128))
    .addStringOption((option) => option.setName('senhapadrao').setDescription('Nova senha padrão.').setMinLength(8).setMaxLength(32))
    .addStringOption((option) => option.setName('tipo').setDescription('Novo tipo.').addChoices({ name: 'Normal', value: 'NORMAL' }, { name: 'FPS', value: 'FPS' })),
  async execute(interaction) {
    const values = { name: 'nome', host: 'ip', port: 'porta', rconPassword: 'rcon', publicAddress: 'endereco', defaultPassword: 'senhapadrao', type: 'tipo' };
    const changes = {};
    for (const [field, option] of Object.entries(values)) {
      const value = option === 'porta' ? interaction.options.getInteger(option) : interaction.options.getString(option);
      if (value != null) changes[field] = value;
    }
    if (!Object.keys(changes).length) throw new Error('Informe pelo menos um campo para alterar.');
    const server = await serverPoolService.edit(interaction.options.getString('id', true), changes);
    await interaction.reply(hidden(`Servidor **${server.name}** atualizado.`));
  },
});

export const removeServerCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('removerservidor').setDescription('Remove um servidor livre do pool.').setDefaultMemberPermissions(adminPermission)
    .addStringOption((option) => option.setName('id').setDescription('ID do servidor.').setRequired(true)),
  async execute(interaction) {
    const server = await serverPoolService.remove(interaction.options.getString('id', true));
    await interaction.reply(hidden(`Servidor **${server.name}** removido do pool.`));
  },
});

export const listServersCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('listarservidores').setDescription('Lista o estado do pool de servidores.').setDefaultMemberPermissions(adminPermission),
  async execute(interaction) {
    await interaction.deferReply({ ephemeral: true });
    const servers = await serverPoolService.list();
    const health = new Map(await Promise.all(servers.map(async (server) => {
      if (server.maintenance || server.enabled === false) return [server.id, null];
      try { await serverPoolService.test(server.id); return [server.id, true]; }
      catch { return [server.id, false]; }
    })));
    const lines = servers.map((server) => {
      const state = server.maintenance ? 'MANUTENÇÃO'
        : server.enabled === false ? 'DESATIVADO'
          : health.get(server.id) === false ? 'OFFLINE'
            : server.reservation ? `OCUPADO · ${server.reservation.matchId}` : 'LIVRE';
      return `**${server.name}** · \`${server.id}\` · ${server.type ?? 'NORMAL'} · ${state}${server.publicAddress ? ` · \`${server.publicAddress}\`` : ''}`;
    });
    await interaction.editReply(lines.join('\n') || 'Nenhum servidor cadastrado.');
  },
});

export const maintenanceServerCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('manutencaoservidor').setDescription('Ativa ou desativa manutenção em um servidor.').setDefaultMemberPermissions(adminPermission)
    .addStringOption((option) => option.setName('id').setDescription('ID do servidor.').setRequired(true))
    .addBooleanOption((option) => option.setName('ativada').setDescription('Estado da manutenção.').setRequired(true)),
  async execute(interaction) {
    const result = await serverPoolService.setMaintenance(interaction.options.getString('id', true), interaction.options.getBoolean('ativada', true));
    await interaction.reply(hidden(`Manutenção do servidor \`${result.serverId}\`: **${result.maintenance ? 'ATIVADA' : 'DESATIVADA'}**.`));
  },
});

export const serverTypeCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('tiposervidor').setDescription('Define se um servidor é Normal ou FPS.').setDefaultMemberPermissions(adminPermission)
    .addStringOption((option) => option.setName('id').setDescription('Use primary para o servidor principal.').setRequired(true))
    .addStringOption((option) => option.setName('tipo').setDescription('Tipo usado na votação.').setRequired(true).addChoices({ name: 'Normal', value: 'NORMAL' }, { name: 'FPS', value: 'FPS' })),
  async execute(interaction) {
    const result = await serverPoolService.setType(interaction.options.getString('id', true), interaction.options.getString('tipo', true));
    await interaction.reply(hidden(`Servidor \`${result.serverId}\` definido como **${result.type}**.`));
  },
});

export const releaseServerCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('liberarservidor').setDescription('Remove uma reserva travada do pool.').setDefaultMemberPermissions(adminPermission)
    .addStringOption((option) => option.setName('id').setDescription('ID do servidor.').setRequired(true))
    .addBooleanOption((option) => option.setName('confirmar').setDescription('Confirma a liberação manual.').setRequired(true)),
  async execute(interaction) {
    if (!interaction.options.getBoolean('confirmar', true)) throw new Error('A liberação não foi confirmada.');
    const id = interaction.options.getString('id', true);
    const released = await serverPoolService.forceRelease(id);
    await interaction.reply(hidden(released ? `Reserva de \`${id}\` removida.` : `O servidor \`${id}\` já estava livre.`));
  },
});
