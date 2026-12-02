import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { mapService } from '../maps/mapService.js';
import { mixEmbed, MIX_COLORS } from '../ui/theme.js';

export const addMapCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('addmap').setDescription('Adiciona ou habilita um mapa no pool.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((o) => o.setName('mapa').setDescription('Nome real, por exemplo de_dust2.').setRequired(true))
    .addStringOption((o) => o.setName('nome').setDescription('Nome exibido, por exemplo Dust 2.').setRequired(true))
    .addStringOption((o) => o.setName('tipo').setDescription('Pool em que o mapa aparecerá.').setRequired(true).addChoices({ name: 'Normal', value: 'NORMAL' }, { name: 'FPS', value: 'FPS' }, { name: 'Ambos', value: 'BOTH' })),
  async execute(interaction) {
    const map = await mapService.add({ gameMapName: interaction.options.getString('mapa', true), displayName: interaction.options.getString('nome', true), poolType: interaction.options.getString('tipo', true) });
    await interaction.reply({ content: `Mapa **${map.displayName}** (${map.gameMapName}) habilitado no pool **${map.poolType}**.`, ephemeral: true });
  },
});

export const removeMapCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('removemap').setDescription('Desabilita um mapa do pool.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((o) => o.setName('mapa').setDescription('Nome real do mapa.').setRequired(true).setAutocomplete(true)),
  async autocomplete(interaction) {
    const query = interaction.options.getFocused().toLocaleLowerCase('pt-BR');
    const maps = (await mapService.list()).filter((map) => map.enabled && (`${map.displayName} ${map.gameMapName}`).toLocaleLowerCase('pt-BR').includes(query));
    await interaction.respond(maps.slice(0, 25).map((map) => ({ name: `${map.displayName} (${map.gameMapName})`.slice(0, 100), value: map.gameMapName })));
  },
  async execute(interaction) {
    const map = await mapService.disable(interaction.options.getString('mapa', true));
    await interaction.reply({ content: `Mapa **${map.displayName}** desabilitado.`, ephemeral: true });
  },
});

export const deletePoolMapCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('removerpoolmap').setDescription('Remove permanentemente um mapa do cadastro do pool.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((o) => o.setName('mapa').setDescription('Mapa que será excluído do cadastro.').setRequired(true).setAutocomplete(true)),
  async autocomplete(interaction) {
    const query = interaction.options.getFocused().toLocaleLowerCase('pt-BR');
    const maps = (await mapService.list()).filter((map) => (`${map.displayName} ${map.gameMapName}`).toLocaleLowerCase('pt-BR').includes(query));
    await interaction.respond(maps.slice(0, 25).map((map) => ({ name: `${map.displayName} (${map.gameMapName})`.slice(0, 100), value: map.gameMapName })));
  },
  async execute(interaction) {
    const map = await mapService.remove(interaction.options.getString('mapa', true));
    await interaction.reply({ content: `Mapa **${map.displayName}** (${map.gameMapName}) removido permanentemente do pool. O arquivo .bsp do servidor não foi apagado.`, ephemeral: true });
  },
});

export const mapsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('mapas').setDescription('Lista o pool de mapas.')
    .addStringOption((o) => o.setName('tipo').setDescription('Filtrar o pool.').addChoices({ name: 'Normal', value: 'NORMAL' }, { name: 'FPS', value: 'FPS' })),
  async execute(interaction) {
    const type = interaction.options.getString('tipo');
    const maps = await mapService.list({ poolType: type });
    const description = maps.length ? maps.map((map) => `${map.enabled ? 'Ativo' : 'Inativo'} · **${map.poolType}** · **${map.displayName}** — \`${map.gameMapName}\``).join('\n') : 'Pool vazio.';
    const enabled = maps.filter((map) => map.enabled).length;
    await interaction.reply({ embeds: [mixEmbed({ color: MIX_COLORS.info, title: 'Map pool competitivo', description }).addFields({ name: 'Ativos', value: String(enabled), inline: true }, { name: 'Total', value: String(maps.length), inline: true })], ephemeral: true });
  },
});

export const mapTypeCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('tipomapa').setDescription('Move um mapa para o pool Normal, FPS ou ambos.').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((o) => o.setName('mapa').setDescription('Nome real do mapa.').setRequired(true).setAutocomplete(true))
    .addStringOption((o) => o.setName('tipo').setDescription('Novo pool.').setRequired(true).addChoices({ name: 'Normal', value: 'NORMAL' }, { name: 'FPS', value: 'FPS' }, { name: 'Ambos', value: 'BOTH' })),
  async autocomplete(interaction) {
    const query = interaction.options.getFocused().toLocaleLowerCase('pt-BR');
    const maps = (await mapService.list()).filter((map) => (`${map.displayName} ${map.gameMapName}`).toLocaleLowerCase('pt-BR').includes(query));
    await interaction.respond(maps.slice(0, 25).map((map) => ({ name: `${map.displayName} (${map.gameMapName}) · ${map.poolType}`.slice(0, 100), value: map.gameMapName })));
  },
  async execute(interaction) {
    const map = await mapService.setType(interaction.options.getString('mapa', true), interaction.options.getString('tipo', true));
    await interaction.reply({ content: `Mapa **${map.displayName}** movido para **${map.poolType}**.`, ephemeral: true });
  },
});
