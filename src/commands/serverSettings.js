import { AttachmentBuilder, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { isIP } from 'node:net';

import { configStore } from '../storage/configStore.js';
import { auditLogService } from '../services/auditLogService.js';
import { gameServerService } from '../services/gameServerService.js';
import { serverPoolService } from '../services/serverPoolService.js';
import { configurePlayerNamePolicy } from '../utils/playerName.js';

const adminPermission = PermissionFlagsBits.Administrator;
const defaults = Object.freeze({
  weaponLimits: { awp: 3 },
  pause: { votesRequired: 3, pausesPerTeam: 3, durationSeconds: 30, reconnectSeconds: 300 },
  competitiveFormat: 'MR16',
  economy: { startMoney: 800, freezeTime: 15, roundTime: 1.75, buyTime: 0.25, c4Timer: 40, friendlyFire: false },
  overtime: { enabled: true, roundsPerSide: 3, startMoney: 10000 },
  queueExpirationMinutes: 60,
  substitution: { enabled: true, delayMinutes: 5, punishAbandonment: true },
  forfeit: { fullTeamVotes: 5, shortTeamVotes: 4, minimumRound: 0 },
  demo: { enabled: true, prefix: 'MIX', directory: '' },
  mapVeto: { banFirst: true, poolLimit: 0 },
  mmr: { kFactor: 50, minElo: 100, initialPlacementMaxElo: 1250 },
  seasonSettings: { placementMatches: 10, topCompressionPercent: 60 },
  punishments: { generalMinutes: [10, 30, 120, 1440, 10080], teamKillMinutes: [30, 60, 1440, 10080], abandonmentMinutes: [30, 60, 1440, 10080] },
  playerNamePolicy: { minLength: 1, maxBytes: 31, caseSensitive: false, pattern: null },
  maxConnectedPlayers: 10,
});

export const cssWeapons = Object.freeze([
  ['ak47', 'AK-47'], ['aug', 'AUG'], ['awp', 'AWP'], ['bizon', 'PP-Bizon'],
  ['cz75a', 'CZ75-Auto'], ['deagle', 'Desert Eagle'], ['elite', 'Dual Berettas'],
  ['famas', 'FAMAS'], ['fiveseven', 'Five-SeveN'], ['g3sg1', 'G3SG1'],
  ['galilar', 'Galil AR'], ['glock', 'Glock-18'], ['m249', 'M249'],
  ['m4a1', 'M4A4'], ['m4a1_silencer', 'M4A1-S'], ['mac10', 'MAC-10'],
  ['mag7', 'MAG-7'], ['mp5sd', 'MP5-SD'], ['mp7', 'MP7'], ['mp9', 'MP9'],
  ['negev', 'Negev'], ['nova', 'Nova'], ['p250', 'P250'], ['p90', 'P90'],
  ['revolver', 'R8 Revolver'], ['sawedoff', 'Sawed-Off'], ['scar20', 'SCAR-20'],
  ['sg556', 'SG 553'], ['ssg08', 'SSG 08'], ['tec9', 'Tec-9'],
  ['ump45', 'UMP-45'], ['usp_silencer', 'USP-S'], ['xm1014', 'XM1014'],
]);

function validHost(value) {
  if (isIP(value)) return true;
  return value.length <= 253 && /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(value);
}

async function updateGameServer(mutator) {
  return configStore.update((config) => ({ ...config, gameServer: mutator({ ...(config.gameServer ?? {}) }) }));
}

async function audit(interaction, type, details = {}) {
  const event = await auditLogService.record(type, { guildId: interaction.guildId, adminId: interaction.user.id, ...details });
  await auditLogService.publish(interaction.client, event);
}

export const rconPasswordCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('senharcon').setDescription('Altera a senha RCON usada pelo bot.').setDefaultMemberPermissions(adminPermission)
    .addStringOption((o) => o.setName('senha').setDescription('Nova senha RCON.').setRequired(true).setMinLength(1).setMaxLength(128)),
  async execute(interaction) {
    const password = interaction.options.getString('senha', true);
    if (/\r|\n|\0/.test(password)) throw new Error('A senha RCON contém caracteres inválidos.');
    await updateGameServer((server) => ({ ...server, rconPassword: password }));
    await audit(interaction, 'RCON_PASSWORD_CHANGED');
    await interaction.reply({ content: 'Senha RCON atualizada. O valor não será exibido nem enviado à auditoria.', ephemeral: true });
  },
});

export const changeServerIpCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('mudarip').setDescription('Altera o IP ou domínio e a porta do servidor.').setDefaultMemberPermissions(adminPermission)
    .addStringOption((o) => o.setName('ip').setDescription('IPv4, IPv6 ou domínio.').setRequired(true).setMaxLength(253))
    .addIntegerOption((o) => o.setName('porta').setDescription('Porta do servidor/RCON.').setRequired(true).setMinValue(1).setMaxValue(65535)),
  async execute(interaction) {
    const host = interaction.options.getString('ip', true).trim();
    const port = interaction.options.getInteger('porta', true);
    if (!validHost(host)) throw new Error('Informe um IPv4, IPv6 ou domínio válido, sem http://.');
    await updateGameServer((server) => ({ ...server, host, port }));
    await audit(interaction, 'GAME_SERVER_ADDRESS_CHANGED', { host, port });
    await interaction.reply({ content: `Servidor alterado para \`${host}:${port}\`.`, ephemeral: true });
  },
});

export const publicAddressCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('enderecopublico').setDescription('Altera o endereço divulgado aos jogadores.').setDefaultMemberPermissions(adminPermission)
    .addStringOption((o) => o.setName('endereco').setDescription('Ex.: jogar.exemplo.com:27015.').setRequired(true).setMaxLength(300)),
  async execute(interaction) {
    const publicAddress = interaction.options.getString('endereco', true).trim();
    if (!publicAddress || /[`\r\n\0]/.test(publicAddress)) throw new Error('Endereço público inválido.');
    await updateGameServer((server) => ({ ...server, publicAddress }));
    await audit(interaction, 'PUBLIC_SERVER_ADDRESS_CHANGED', { publicAddress });
    await interaction.reply({ content: `Endereço público alterado para \`${publicAddress}\`.`, ephemeral: true });
  },
});

export const defaultServerPasswordCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('senhaservidor').setDescription('Altera a senha restaurada depois das partidas.').setDefaultMemberPermissions(adminPermission)
    .addStringOption((o) => o.setName('senha').setDescription('8 a 32 caracteres: letras, números, _ ou -.').setRequired(true).setMinLength(8).setMaxLength(32)),
  async execute(interaction) {
    const password = interaction.options.getString('senha', true);
    if (!/^[A-Za-z0-9_-]{8,32}$/.test(password)) throw new Error('Use somente letras, números, _ ou -, entre 8 e 32 caracteres.');
    await updateGameServer((server) => ({ ...server, defaultPassword: password }));
    await audit(interaction, 'DEFAULT_SERVER_PASSWORD_CHANGED');
    await interaction.reply({ content: 'Senha padrão do servidor atualizada. O valor não será exibido nem enviado à auditoria.', ephemeral: true });
  },
});

export const weaponLimitCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('limitearma').setDescription('Consulta, define ou remove o limite de uma arma por time.').setDefaultMemberPermissions(adminPermission)
    .addStringOption((o) => o.setName('arma').setDescription('Arma do CS:GO Legacy.').setRequired(true).setAutocomplete(true))
    .addIntegerOption((o) => o.setName('numero').setDescription('Novo limite por time.').setMinValue(1).setMaxValue(10))
    .addStringOption((o) => o.setName('desejaremover').setDescription('Remove o limite existente.').addChoices({ name: 'Sim', value: 'sim' }, { name: 'Não', value: 'nao' })),
  async autocomplete(interaction) {
    const query = interaction.options.getFocused().toLocaleLowerCase('pt-BR');
    await interaction.respond(cssWeapons.filter(([value, label]) => value.includes(query) || label.toLocaleLowerCase('pt-BR').includes(query)).slice(0, 25)
      .map(([value, label]) => ({ name: label, value })));
  },
  async execute(interaction) {
    const weapon = interaction.options.getString('arma', true).toLowerCase();
    if (!cssWeapons.some(([value]) => value === weapon)) throw new Error('Selecione uma arma válida no autocomplete.');
    const number = interaction.options.getInteger('numero');
    const remove = interaction.options.getString('desejaremover') === 'sim';
    const config = await configStore.get();
    if (number == null && !remove) {
      const current = config.weaponLimits?.[weapon] ?? (weapon === 'awp' ? 3 : 0);
      await interaction.reply({ content: current > 0 ? `O limite de **${weapon}** é **${current} por time**.` : `A arma **${weapon}** está sem limite.`, ephemeral: true });
      return;
    }
    const limit = remove ? 0 : number;
    if (!Number.isInteger(limit)) throw new Error('Informe o número ou escolha “Sim” em desejaremover.');
    const result = await gameServerService.configureWeaponLimit(weapon, limit);
    if (!result.ok) throw new Error('O plugin não confirmou a alteração do limite.');
    await configStore.update((current) => {
      const weaponLimits = { ...(current.weaponLimits ?? { awp: 3 }) };
      weaponLimits[weapon] = limit;
      return { ...current, weaponLimits };
    });
    await audit(interaction, remove ? 'WEAPON_LIMIT_REMOVED' : 'WEAPON_LIMIT_CHANGED', { weapon, limit });
    await interaction.reply({ content: remove ? `Limite de **${weapon}** removido.` : `Limite de **${weapon}** alterado para **${limit} por time**.`, ephemeral: true });
  },
});

export const queueSizeCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('tamanhofila').setDescription('Altera o formato padrão das novas filas.').setDefaultMemberPermissions(adminPermission)
    .addIntegerOption((o) => o.setName('jogadores').setDescription('Formato padrão.').setRequired(true).addChoices(
      { name: '1v1', value: 2 }, { name: '2v2', value: 4 }, { name: '3v3', value: 6 }, { name: '4v4', value: 8 }, { name: '5v5', value: 10 },
    )),
  async execute(interaction) {
    const queueSize = interaction.options.getInteger('jogadores', true);
    await configStore.update((config) => ({ ...config, queueSize }));
    await audit(interaction, 'QUEUE_SIZE_CHANGED', { queueSize });
    await interaction.reply({ content: `Novas filas usarão **${queueSize / 2}v${queueSize / 2}** por padrão.`, ephemeral: true });
  },
});

export const joinTimeoutCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('tempoentrada').setDescription('Altera o prazo para entrar no servidor.').setDefaultMemberPermissions(adminPermission)
    .addIntegerOption((o) => o.setName('minutos').setDescription('Prazo em minutos.').setRequired(true).setMinValue(1).setMaxValue(60)),
  async execute(interaction) {
    const waitingPlayersTimeoutMinutes = interaction.options.getInteger('minutos', true);
    await configStore.update((config) => ({ ...config, waitingPlayersTimeoutMinutes }));
    await audit(interaction, 'JOIN_TIMEOUT_CHANGED', { waitingPlayersTimeoutMinutes });
    await interaction.reply({ content: `Prazo de entrada alterado para **${waitingPlayersTimeoutMinutes} minutos**.`, ephemeral: true });
  },
});

export const requireVoiceCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('exigircall').setDescription('Define se entrar na fila exige estar na call.').setDefaultMemberPermissions(adminPermission)
    .addBooleanOption((o) => o.setName('ativado').setDescription('Ativar ou desativar.').setRequired(true)),
  async execute(interaction) {
    const requireVoiceChannel = interaction.options.getBoolean('ativado', true);
    await configStore.update((config) => ({ ...config, requireVoiceChannel }));
    await audit(interaction, 'QUEUE_VOICE_REQUIREMENT_CHANGED', { requireVoiceChannel });
    await interaction.reply({ content: `Exigência de call ${requireVoiceChannel ? 'ativada' : 'desativada'} para novas filas.`, ephemeral: true });
  },
});

export const cancelVoteCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('votocancelar').setDescription('Altera a porcentagem necessária para cancelar.').setDefaultMemberPermissions(adminPermission)
    .addIntegerOption((o) => o.setName('porcentagem').setDescription('Entre 1 e 100.').setRequired(true).setMinValue(1).setMaxValue(100)),
  async execute(interaction) {
    const percentage = interaction.options.getInteger('porcentagem', true);
    await configStore.update((config) => ({ ...config, cancelVoteThreshold: percentage / 100 }));
    await audit(interaction, 'CANCEL_VOTE_THRESHOLD_CHANGED', { percentage });
    await interaction.reply({ content: `Cancelamento comum agora exige **${percentage}%** dos jogadores.`, ephemeral: true });
  },
});

export const pauseSettingsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('configurarpausa').setDescription('Altera votos, quantidade e duração das pausas.').setDefaultMemberPermissions(adminPermission)
    .addIntegerOption((o) => o.setName('votos').setDescription('Votos necessários por time.').setRequired(true).setMinValue(1).setMaxValue(5))
    .addIntegerOption((o) => o.setName('quantidade').setDescription('Pausas disponíveis por time.').setRequired(true).setMinValue(0).setMaxValue(10))
    .addIntegerOption((o) => o.setName('segundos').setDescription('Duração da pausa tática.').setRequired(true).setMinValue(5).setMaxValue(300))
    .addIntegerOption((o) => o.setName('reconexao').setDescription('Pause por desconexão, em segundos.').setRequired(true).setMinValue(30).setMaxValue(900)),
  async execute(interaction) {
    const pause = {
      votesRequired: interaction.options.getInteger('votos', true),
      pausesPerTeam: interaction.options.getInteger('quantidade', true),
      durationSeconds: interaction.options.getInteger('segundos', true),
      reconnectSeconds: interaction.options.getInteger('reconexao', true),
    };
    const result = await gameServerService.configurePause(pause);
    if (!result.ok) throw new Error('O plugin não confirmou a configuração das pausas.');
    await configStore.update((config) => ({ ...config, pause }));
    await audit(interaction, 'PAUSE_SETTINGS_CHANGED', pause);
    await interaction.reply({ content: `Pausas configuradas: ${pause.votesRequired} voto(s), ${pause.pausesPerTeam} por time, ${pause.durationSeconds}s; reconexão ${pause.reconnectSeconds}s.`, ephemeral: true });
  },
});

export const testServerCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('testarservidor').setDescription('Testa RCON e o plugin MIX.').setDefaultMemberPermissions(adminPermission)
    .addStringOption((o) => o.setName('id').setDescription('ID do servidor; vazio testa o principal.')),
  async execute(interaction) {
    await interaction.deferReply({ ephemeral: true });
    const id = interaction.options.getString('id') ?? 'primary';
    await serverPoolService.test(id);
    await interaction.editReply(`Servidor \`${id}\`: conexão RCON e plugin MIX funcionando.`);
  },
});

export const competitiveFormatCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('formatocompetitivo').setDescription('Alterna o servidor entre MR13 e MR16.').setDefaultMemberPermissions(adminPermission)
    .addStringOption((o) => o.setName('formato').setDescription('Formato da partida.').setRequired(true)
      .addChoices({ name: 'MR13 (12 rounds por metade)', value: 'MR13' }, { name: 'MR16 (15 rounds por metade)', value: 'MR16' })),
  async execute(interaction) {
    const competitiveFormat = interaction.options.getString('formato', true);
    const result = await gameServerService.configureCompetitiveFormat(competitiveFormat);
    if (!result.ok) throw new Error('O plugin não confirmou o formato competitivo.');
    await configStore.update((config) => ({ ...config, competitiveFormat }));
    await audit(interaction, 'COMPETITIVE_FORMAT_CHANGED', { competitiveFormat });
    await interaction.reply({ content: `Formato competitivo alterado para **${competitiveFormat}**.`, ephemeral: true });
  },
});

export const economySettingsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('economiapartida').setDescription('Consulta ou altera as regras econômicas da partida.').setDefaultMemberPermissions(adminPermission)
    .addIntegerOption((o) => o.setName('dinheiro').setDescription('Dinheiro inicial, de 0 a 16000.').setMinValue(0).setMaxValue(16000))
    .addIntegerOption((o) => o.setName('freezetime').setDescription('Freeze time em segundos.').setMinValue(0).setMaxValue(60))
    .addNumberOption((o) => o.setName('roundtime').setDescription('Duração do round em minutos.').setMinValue(0.5).setMaxValue(10))
    .addNumberOption((o) => o.setName('buytime').setDescription('Tempo de compra em minutos.').setMinValue(0).setMaxValue(10))
    .addIntegerOption((o) => o.setName('c4timer').setDescription('Tempo da C4 em segundos.').setMinValue(10).setMaxValue(120)),
  async execute(interaction) {
    const saved = (await configStore.get()).economy ?? {};
    const supplied = ['dinheiro', 'freezetime', 'roundtime', 'buytime', 'c4timer']
      .some((name) => interaction.options.get(name) != null);
    const economy = {
      startMoney: interaction.options.getInteger('dinheiro') ?? saved.startMoney ?? 800,
      freezeTime: interaction.options.getInteger('freezetime') ?? saved.freezeTime ?? 15,
      roundTime: interaction.options.getNumber('roundtime') ?? saved.roundTime ?? 1.75,
      buyTime: interaction.options.getNumber('buytime') ?? saved.buyTime ?? 0.25,
      c4Timer: interaction.options.getInteger('c4timer') ?? saved.c4Timer ?? 40,
      friendlyFire: false,
    };
    const summary = `Dinheiro: $${economy.startMoney}; freeze: ${economy.freezeTime}s; round: ${economy.roundTime}min; compra: ${economy.buyTime}min; C4: ${economy.c4Timer}s; fogo amigo: ${economy.friendlyFire ? 'ligado' : 'desligado'}.`;
    if (!supplied) {
      await interaction.reply({ content: summary, ephemeral: true });
      return;
    }
    const result = await gameServerService.configureEconomy(economy);
    if (!result.ok) throw new Error('O plugin não confirmou as regras econômicas.');
    await configStore.update((config) => ({ ...config, economy }));
    await audit(interaction, 'MATCH_ECONOMY_CHANGED', economy);
    await interaction.reply({ content: `Economia atualizada. ${summary}`, ephemeral: true });
  },
});

export const forfeitSettingsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('configurarrendicao').setDescription('Configura a votação de rendição no jogo.').setDefaultMemberPermissions(adminPermission)
    .addIntegerOption((o) => o.setName('votostimecheio').setDescription('Votos com cinco jogadores.').setRequired(true).setMinValue(1).setMaxValue(5))
    .addIntegerOption((o) => o.setName('votostimereduzido').setDescription('Votos quando falta jogador.').setRequired(true).setMinValue(1).setMaxValue(5))
    .addIntegerOption((o) => o.setName('roundminimo').setDescription('Round mínimo para permitir rendição.').setRequired(true).setMinValue(0).setMaxValue(60)),
  async execute(interaction) {
    const forfeit = { fullTeamVotes: interaction.options.getInteger('votostimecheio', true), shortTeamVotes: interaction.options.getInteger('votostimereduzido', true), minimumRound: interaction.options.getInteger('roundminimo', true) };
    const result = await gameServerService.configureForfeit(forfeit);
    if (!result.ok) throw new Error('O plugin não confirmou a configuração de rendição.');
    await configStore.update((config) => ({ ...config, forfeit }));
    await audit(interaction, 'FORFEIT_SETTINGS_CHANGED', forfeit);
    await interaction.reply({ content: `Rendição: ${forfeit.fullTeamVotes} votos com time cheio, ${forfeit.shortTeamVotes} com time reduzido, disponível no round ${forfeit.minimumRound}.`, ephemeral: true });
  },
});

export const substitutionSettingsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('configurarsub').setDescription('Configura substituição automática por desconexão.').setDefaultMemberPermissions(adminPermission)
    .addBooleanOption((o) => o.setName('ativado').setDescription('Abrir call de SUB automaticamente.').setRequired(true))
    .addIntegerOption((o) => o.setName('minutos').setDescription('Tempo para aguardar reconexão.').setRequired(true).setMinValue(1).setMaxValue(15))
    .addBooleanOption((o) => o.setName('punirabandono').setDescription('Registrar abandono para punição/MMR.').setRequired(true)),
  async execute(interaction) {
    const substitution = { enabled: interaction.options.getBoolean('ativado', true), delayMinutes: interaction.options.getInteger('minutos', true), punishAbandonment: interaction.options.getBoolean('punirabandono', true) };
    const config = await configStore.get();
    const pause = { ...(config.pause ?? {}), reconnectSeconds: substitution.delayMinutes * 60 };
    const result = await gameServerService.configurePause(pause);
    if (!result.ok) throw new Error('O plugin não confirmou o tempo de reconexão.');
    await configStore.update((current) => ({ ...current, substitution, pause }));
    await audit(interaction, 'SUBSTITUTION_SETTINGS_CHANGED', substitution);
    await interaction.reply({ content: `SUB automático ${substitution.enabled ? 'ativado' : 'desativado'}; espera de ${substitution.delayMinutes} minuto(s); punição ${substitution.punishAbandonment ? 'ativada' : 'desativada'}.`, ephemeral: true });
  },
});

export const queueExpirationCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('expiracaofila').setDescription('Configura quando a fila aberta será reiniciada.').setDefaultMemberPermissions(adminPermission)
    .addIntegerOption((o) => o.setName('minutos').setDescription('Tempo entre 5 minutos e 24 horas.').setRequired(true).setMinValue(5).setMaxValue(1440)),
  async execute(interaction) {
    const queueExpirationMinutes = interaction.options.getInteger('minutos', true);
    await configStore.update((config) => ({ ...config, queueExpirationMinutes }));
    await audit(interaction, 'QUEUE_EXPIRATION_CHANGED', { queueExpirationMinutes });
    await interaction.reply({ content: `Filas abertas serão reiniciadas após ${queueExpirationMinutes} minuto(s).`, ephemeral: true });
  },
});

export const demoSettingsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('configurardemo').setDescription('Configura gravação de demos pelo SourceTV.').setDefaultMemberPermissions(adminPermission)
    .addBooleanOption((o) => o.setName('ativado').setDescription('Ativar gravação.').setRequired(true))
    .addStringOption((o) => o.setName('prefixo').setDescription('Prefixo seguro do arquivo.').setMinLength(1).setMaxLength(31))
    .addStringOption((o) => o.setName('diretorio').setDescription('Subdiretório simples ou vazio para a raiz.').setMaxLength(63)),
  async execute(interaction) {
    const saved = (await configStore.get()).demo ?? defaults.demo;
    const demo = { enabled: interaction.options.getBoolean('ativado', true), prefix: interaction.options.getString('prefixo') ?? saved.prefix, directory: interaction.options.getString('diretorio') ?? saved.directory };
    const result = await gameServerService.configureDemo(demo);
    if (!result.ok) throw new Error('O plugin não confirmou a configuração de demo.');
    await configStore.update((config) => ({ ...config, demo }));
    await audit(interaction, 'DEMO_SETTINGS_CHANGED', demo);
    await interaction.reply({ content: `Demos ${demo.enabled ? 'ativadas' : 'desativadas'}; prefixo ${demo.prefix}; diretório ${demo.directory || 'raiz do jogo'}.`, ephemeral: true });
  },
});

export const mapSettingsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('configurarmapas').setDescription('Configura o comportamento do veto de mapas.').setDefaultMemberPermissions(adminPermission)
    .addBooleanOption((o) => o.setName('banprimeiro').setDescription('Começar o veto com um ban.').setRequired(true))
    .addIntegerOption((o) => o.setName('limitepool').setDescription('0 usa todos os mapas habilitados.').setRequired(true).setMinValue(0).setMaxValue(50)),
  async execute(interaction) {
    const mapVeto = { banFirst: interaction.options.getBoolean('banprimeiro', true), poolLimit: interaction.options.getInteger('limitepool', true) };
    await configStore.update((config) => ({ ...config, mapVeto }));
    await audit(interaction, 'MAP_VETO_SETTINGS_CHANGED', mapVeto);
    await interaction.reply({ content: `Veto ${mapVeto.banFirst ? 'começa com ban' : 'começa diretamente nas escolhas'}; pool: ${mapVeto.poolLimit || 'todos os mapas ativos'}.`, ephemeral: true });
  },
});

export const mmrSettingsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('configurarmmr').setDescription('Configura limites do Elo estilo FACEIT; K permanece fixo em 50.').setDefaultMemberPermissions(adminPermission)
    .addIntegerOption((o) => o.setName('mmrminimo').setDescription('Piso de MMR.').setMinValue(0).setMaxValue(5000))
    .addIntegerOption((o) => o.setName('maxplacement').setDescription('Máximo de MMR na colocação inicial.').setMinValue(100).setMaxValue(10000)),
  async execute(interaction) {
    const previous = (await configStore.get()).mmr ?? defaults.mmr;
    const mmr = { kFactor: 50, minElo: interaction.options.getInteger('mmrminimo') ?? previous.minElo ?? 100, initialPlacementMaxElo: interaction.options.getInteger('maxplacement') ?? previous.initialPlacementMaxElo ?? 1250 };
    await configStore.update((config) => ({ ...config, mmr }));
    await audit(interaction, 'MMR_SETTINGS_CHANGED', mmr);
    await interaction.reply({ content: 'Limites atualizados. O Elo usa K 50 fixo e somente resultado + probabilidade dos times, como na FACEIT.', ephemeral: true });
  },
});

export const seasonSettingsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('configurartemporada').setDescription('Configura placements e soft reset das próximas temporadas.').setDefaultMemberPermissions(adminPermission)
    .addIntegerOption((o) => o.setName('placements').setDescription('Partidas de colocação.').setRequired(true).setMinValue(1).setMaxValue(30))
    .addIntegerOption((o) => o.setName('compressaotop').setDescription('Percentual mantido acima de 2001 no Level 10.').setRequired(true).setMinValue(0).setMaxValue(100)),
  async execute(interaction) {
    const seasonSettings = { placementMatches: interaction.options.getInteger('placements', true), topCompressionPercent: interaction.options.getInteger('compressaotop', true) };
    await configStore.update((config) => ({ ...config, seasonSettings }));
    await audit(interaction, 'SEASON_SETTINGS_CHANGED', seasonSettings);
    await interaction.reply({ content: `Próximos placements: ${seasonSettings.placementMatches}; compressão do topo: ${seasonSettings.topCompressionPercent}%.`, ephemeral: true });
  },
});

function parseDurations(value) {
  const parsed = value.split(',').map((item) => Number.parseInt(item.trim(), 10));
  if (!parsed.length || parsed.length > 10 || parsed.some((number) => !Number.isInteger(number) || number < 1 || number > 525600)) throw new Error('Use de 1 a 10 durações em minutos, separadas por vírgula.');
  return parsed;
}

export const punishmentSettingsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('configurarpunicao').setDescription('Configura a progressão automática de punições.').setDefaultMemberPermissions(adminPermission)
    .addStringOption((o) => o.setName('geral').setDescription('Minutos separados por vírgula: 10,30,120...').setRequired(true).setMaxLength(100))
    .addStringOption((o) => o.setName('teamkill').setDescription('Minutos por reincidência: 30,60,1440...').setRequired(true).setMaxLength(100))
    .addStringOption((o) => o.setName('abandono').setDescription('Minutos por abandono: 30,60,1440...').setRequired(true).setMaxLength(100)),
  async execute(interaction) {
    const punishments = { generalMinutes: parseDurations(interaction.options.getString('geral', true)), teamKillMinutes: parseDurations(interaction.options.getString('teamkill', true)), abandonmentMinutes: parseDurations(interaction.options.getString('abandono', true)) };
    await configStore.update((config) => ({ ...config, punishments }));
    await audit(interaction, 'PUNISHMENT_SETTINGS_CHANGED', { general: punishments.generalMinutes.join(','), teamKill: punishments.teamKillMinutes.join(','), abandonment: punishments.abandonmentMinutes.join(',') });
    await interaction.reply({ content: 'Progressão das punições atualizada.', ephemeral: true });
  },
});

export const playerNameSettingsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('configurarnome').setDescription('Configura a validação dos nomes competitivos.').setDefaultMemberPermissions(adminPermission)
    .addIntegerOption((o) => o.setName('minimo').setDescription('Quantidade mínima de caracteres.').setRequired(true).setMinValue(1).setMaxValue(20))
    .addIntegerOption((o) => o.setName('maxbytes').setDescription('Tamanho máximo em bytes, até o limite da engine.').setRequired(true).setMinValue(3).setMaxValue(31))
    .addStringOption((o) => o.setName('caracteres').setDescription('Política de caracteres.').setRequired(true).addChoices({ name: 'Livre seguro', value: 'livre' }, { name: 'Letras, números, espaço, _ e -', value: 'competitivo' }, { name: 'Somente letras e números', value: 'alfanumerico' }))
    .addBooleanOption((o) => o.setName('diferenciarmaiusculas').setDescription('Nomes iguais com caixa diferente contam como distintos.').setRequired(true)),
  async execute(interaction) {
    const mode = interaction.options.getString('caracteres', true);
    const patterns = { livre: null, competitivo: '^[\\p{L}\\p{N} _-]+$', alfanumerico: '^[\\p{L}\\p{N}]+$' };
    const playerNamePolicy = { minLength: interaction.options.getInteger('minimo', true), maxBytes: interaction.options.getInteger('maxbytes', true), caseSensitive: interaction.options.getBoolean('diferenciarmaiusculas', true), pattern: patterns[mode] };
    if (playerNamePolicy.minLength > playerNamePolicy.maxBytes) throw new Error('O mínimo não pode ser maior que o máximo em bytes.');
    configurePlayerNamePolicy(playerNamePolicy);
    await configStore.update((config) => ({ ...config, playerNamePolicy }));
    await audit(interaction, 'PLAYER_NAME_POLICY_CHANGED', { ...playerNamePolicy, pattern: mode });
    await interaction.reply({ content: 'Política de nomes competitivos atualizada.', ephemeral: true });
  },
});

export const connectedPlayerLimitCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('limiteconectados').setDescription('Configura o máximo de humanos conectados ao servidor.').setDefaultMemberPermissions(adminPermission)
    .addIntegerOption((o) => o.setName('jogadores').setDescription('Entre 2 e 10.').setRequired(true).setMinValue(2).setMaxValue(10)),
  async execute(interaction) {
    const maxConnectedPlayers = interaction.options.getInteger('jogadores', true);
    const result = await gameServerService.configurePlayerLimit(maxConnectedPlayers);
    if (!result.ok) throw new Error('O plugin não confirmou o limite de jogadores.');
    await configStore.update((config) => ({ ...config, maxConnectedPlayers }));
    await audit(interaction, 'CONNECTED_PLAYER_LIMIT_CHANGED', { maxConnectedPlayers });
    await interaction.reply({ content: `Limite alterado para ${maxConnectedPlayers} jogadores humanos.`, ephemeral: true });
  },
});

export function sanitizedConfig(config) {
  const clean = structuredClone(config);
  if (clean.antiCheat) delete clean.antiCheat.webhookUrl;
  if (clean.gameServer) {
    delete clean.gameServer.rconPassword;
    delete clean.gameServer.defaultPassword;
  }
  if (Array.isArray(clean.gameServers)) {
    for (const server of clean.gameServers) {
      delete server.rconPassword;
      delete server.defaultPassword;
    }
  }
  delete clean.serverReservations;
  return clean;
}

export const viewServerConfigCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('verconfigservidor').setDescription('Mostra a configuração atual sem revelar senhas.').setDefaultMemberPermissions(adminPermission),
  async execute(interaction) {
    const config = await configStore.get();
    const safe = sanitizedConfig(config);
    const credentials = `RCON: ${config.gameServer?.rconPassword || process.env.CSS_RCON_PASSWORD ? 'configurada' : 'ausente'}; senha padrão: ${config.gameServer?.defaultPassword || process.env.CSS_DEFAULT_SERVER_PASSWORD ? 'configurada' : 'ausente'}`;
    const text = `${credentials}\n\n${JSON.stringify(safe, null, 2)}`;
    if (text.length <= 1900) await interaction.reply({ content: `\`\`\`json\n${text}\n\`\`\``, ephemeral: true });
    else await interaction.reply({ content: credentials, files: [new AttachmentBuilder(Buffer.from(JSON.stringify(safe, null, 2)), { name: 'mix-config-segura.json' })], ephemeral: true });
  },
});

export const resetSettingsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('restaurarpadrao').setDescription('Restaura uma categoria de configuração.').setDefaultMemberPermissions(adminPermission)
    .addStringOption((o) => o.setName('categoria').setDescription('Categoria a restaurar.').setRequired(true).addChoices(
      { name: 'Fila', value: 'fila' }, { name: 'Substituição', value: 'sub' }, { name: 'Rendição', value: 'rendicao' }, { name: 'Demo', value: 'demo' },
      { name: 'Mapas/Veto', value: 'mapas' }, { name: 'MMR', value: 'mmr' }, { name: 'Temporada', value: 'temporada' }, { name: 'Punições', value: 'punicoes' },
      { name: 'Nomes', value: 'nomes' }, { name: 'Limite de jogadores', value: 'jogadores' }, { name: 'Armas', value: 'armas' },
      { name: 'Pausas', value: 'pausas' }, { name: 'Economia', value: 'economia' }, { name: 'Formato competitivo', value: 'formato' }, { name: 'Prorrogação', value: 'prorrogacao' })),
  async execute(interaction) {
    const category = interaction.options.getString('categoria', true);
    const updates = {
      fila: { queueExpirationMinutes: defaults.queueExpirationMinutes, queueSize: 10, waitingPlayersTimeoutMinutes: 10, requireVoiceChannel: true, cancelVoteThreshold: 0.6 },
      sub: { substitution: defaults.substitution, pause: defaults.pause }, rendicao: { forfeit: defaults.forfeit }, demo: { demo: defaults.demo }, mapas: { mapVeto: defaults.mapVeto },
      mmr: { mmr: defaults.mmr }, temporada: { seasonSettings: defaults.seasonSettings }, punicoes: { punishments: defaults.punishments },
      nomes: { playerNamePolicy: defaults.playerNamePolicy }, jogadores: { maxConnectedPlayers: defaults.maxConnectedPlayers }, armas: { weaponLimits: defaults.weaponLimits },
      pausas: { pause: defaults.pause }, economia: { economy: defaults.economy }, formato: { competitiveFormat: defaults.competitiveFormat }, prorrogacao: { overtime: defaults.overtime },
    }[category];
    const current = await configStore.get();
    if (category === 'armas') {
      for (const weapon of Object.keys(current.weaponLimits ?? {})) await gameServerService.configureWeaponLimit(weapon, 0);
      await gameServerService.configureWeaponLimits(defaults.weaponLimits);
    }
    await configStore.update((config) => ({ ...config, ...structuredClone(updates) }));
    if (category === 'rendicao') await gameServerService.configureForfeit(defaults.forfeit);
    if (category === 'demo') await gameServerService.configureDemo(defaults.demo);
    if (category === 'jogadores') await gameServerService.configurePlayerLimit(defaults.maxConnectedPlayers);
    if (category === 'nomes') configurePlayerNamePolicy(defaults.playerNamePolicy);
    if (category === 'sub' || category === 'pausas') await gameServerService.configurePause(defaults.pause);
    if (category === 'economia') await gameServerService.configureEconomy(defaults.economy);
    if (category === 'formato') await gameServerService.configureCompetitiveFormat(defaults.competitiveFormat);
    if (category === 'prorrogacao') await gameServerService.configureOvertime(defaults.overtime);
    await audit(interaction, 'SETTINGS_CATEGORY_RESET', { category });
    await interaction.reply({ content: `Categoria **${category}** restaurada para o padrão.`, ephemeral: true });
  },
});

export const exportSettingsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('exportarconfig').setDescription('Exporta um backup sem tokens ou senhas.').setDefaultMemberPermissions(adminPermission),
  async execute(interaction) {
    const safe = sanitizedConfig(await configStore.get());
    await interaction.reply({ content: 'Backup seguro da configuração:', files: [new AttachmentBuilder(Buffer.from(JSON.stringify(safe, null, 2)), { name: 'mix-config-backup.json' })], ephemeral: true });
  },
});

export const importSettingsCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('importarconfig').setDescription('Importa um backup de configuração sem credenciais.').setDefaultMemberPermissions(adminPermission)
    .addAttachmentOption((o) => o.setName('arquivo').setDescription('Arquivo JSON exportado pelo MIX.').setRequired(true)),
  async execute(interaction) {
    const attachment = interaction.options.getAttachment('arquivo', true);
    if (attachment.size > 256_000 || !attachment.name.toLowerCase().endsWith('.json')) throw new Error('Envie um JSON de até 256 KB.');
    const response = await fetch(attachment.url);
    if (!response.ok) throw new Error('Não foi possível baixar o backup enviado.');
    const imported = JSON.parse(await response.text());
    if (!imported || typeof imported !== 'object' || Array.isArray(imported)) throw new Error('Backup inválido.');
    if (imported.gameServer) { delete imported.gameServer.rconPassword; delete imported.gameServer.defaultPassword; }
    delete imported.gameServers;
    delete imported.serverReservations;
    const current = await configStore.get();
    await configStore.save({ ...current, ...imported, gameServer: { ...(current.gameServer ?? {}), ...(imported.gameServer ?? {}) } });
    configurePlayerNamePolicy(imported.playerNamePolicy ?? current.playerNamePolicy);
    await audit(interaction, 'SETTINGS_IMPORTED', { fileName: attachment.name });
    await interaction.reply({ content: 'Configuração importada. Credenciais existentes foram preservadas.', ephemeral: true });
  },
});
