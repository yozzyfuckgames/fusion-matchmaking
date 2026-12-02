import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

import { mixEmbed, MIX_COLORS } from '../ui/theme.js';

function lines(entries) {
  return entries.map(([command, description]) => `\`/${command}\` — ${description}`).join('\n');
}

export const helpCommand = Object.freeze({
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Mostra todos os comandos e instruções disponíveis para jogadores.'),

  async execute(interaction) {
    const discord = mixEmbed({
      color: MIX_COLORS.primary,
      title: 'MIX · Ajuda dos jogadores',
      description: 'Use os botões da fila para entrar ou sair. Quando a partida fechar, acompanhe formato, draft, veto, IP e senha pela sala privada da partida.',
    }).addFields(
      {
        name: 'Conta e estatísticas',
        value: lines([
          ['sincronizarnome', 'usa seu nome atual do Discord no cadastro competitivo'],
          ['mudarnome', 'registra um nome competitivo único'],
          ['profile', 'mostra perfil, MMR, vitórias e derrotas'],
          ['leaderboard', 'abre a classificação por MMR'],
          ['mapstats', 'mostra win rate, K/D/A, HS% e ADR por mapa'],
          ['status', 'mostra filas, servidores livres e partidas ativas'],
          ['fairplay', 'avalia a reputação de outro jogador após a partida'],
          ['reputacao', 'consulta a reputação/fair play'],
          ['historico', 'mostra o histórico competitivo'],
          ['sistemaelo', 'explica ELO, níveis e placements'],
        ]),
      },
      {
        name: 'Partidas e comunidade',
        value: lines([
          ['party', 'cria e gerencia uma party'],
          ['mapas', 'lista os mapas ativos do pool'],
          ['cancel', 'abre uma votação de cancelamento na sala correta'],
          ['reportar', 'envia uma denúncia com Match ID e evidências'],
          ['recurso', 'envia recurso de uma denúncia recebida'],
          ['listarregras', 'mostra o regulamento completo do MIX'],
          ['help', 'mostra esta ajuda'],
        ]),
      },
    );

    const game = mixEmbed({ color: MIX_COLORS.info, title: 'Comandos dentro do jogo' })
      .setDescription('Todos aceitam os prefixos `.`, `!` ou `/`. Exemplo: `.ready`, `!ready` e `/ready`.')
      .addFields(
        { name: 'Ready', value: '`r`, `ready`, `pronto` — confirmar\n`unready`, `ur` — remover confirmação' },
        { name: 'Knife e partida', value: '`stay`, `ficar` — manter lados\n`swap`, `trocar` — trocar lados\n`pause` — votar por pausa\n`ff`, `render` — votar por rendição' },
        { name: 'Armas e dinheiro', value: '`devolver` — vende a arma equipada por 100%\n`vender` — abre o menu de venda\n`doardinheiro` — mire no aliado e informe o valor\n`pedirdinheiro` — mire no aliado e informe o valor desejado\n`help`, `ajuda` — mostra a ajuda no jogo' },
      );

    await interaction.reply({ embeds: [discord, game], flags: MessageFlags.Ephemeral });
  },
});

export const helpAdminCommand = Object.freeze({
  data: new SlashCommandBuilder()
    .setName('helpadm')
    .setDescription('Mostra todos os comandos administrativos do sistema MIX.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
      await interaction.reply({ content: 'Este comando é exclusivo para administradores.', flags: MessageFlags.Ephemeral });
      return;
    }
    const setup = mixEmbed({ color: MIX_COLORS.primary, title: 'MIX · Ajuda administrativa' }).addFields(
      {
        name: 'Instalação e servidor',
        value: lines([
          ['configurarmix', 'cria ou sincroniza canais e cargos oficiais'],
          ['mudarip', 'altera IP/domínio e porta RCON'],
          ['enderecopublico', 'altera o endereço divulgado aos jogadores'],
          ['senharcon', 'altera a credencial RCON usada pelo bot'],
          ['senhaservidor', 'define a senha restaurada depois das partidas'],
          ['testarservidor', 'testa RCON e o plugin MIX'],
          ['verconfigservidor', 'exibe a configuração sem revelar senhas'],
          ['limiteconectados', 'define o máximo de humanos conectados'],
        ]),
      },
      {
        name: 'Fila e partida',
        value: lines([
          ['startfila', 'cria a fila oficial'],
          ['tamanhofila', 'define o padrão de 1v1 até 5v5'],
          ['reconfigurarfila', 'altera uma fila já existente'],
          ['resetarfila', 'esvazia e reabre a fila'],
          ['tirardafila', 'remove um jogador da fila'],
          ['removerfila', 'remove a fila e sua mensagem'],
          ['expiracaofila', 'configura a renovação automática'],
          ['alertafila', 'configura avisos em 7/10, 8/10, 9/10 ou outros limites'],
          ['exigircall', 'ativa ou desativa a exigência de call'],
          ['tempoentrada', 'define o prazo para entrar no servidor'],
          ['votocancelar', 'define o percentual de cancelamento'],
          ['canceladm', 'cancela imediatamente uma partida'],
          ['forcarinicio', 'força o início do knife'],
          ['sub', 'substitui um jogador'],
        ]),
      },
    );

    const competition = mixEmbed({ color: MIX_COLORS.info, title: 'Configuração competitiva' }).addFields(
      {
        name: 'Mapas e regras do servidor',
        value: lines([
          ['addmap', 'adiciona ou habilita um mapa'],
          ['removemap', 'desabilita um mapa'],
          ['removerpoolmap', 'exclui um mapa do cadastro'],
          ['configurarmapas', 'configura pool e veto'],
          ['tipomapa', 'separa cada mapa entre o pool Normal, FPS ou ambos'],
          ['formatocompetitivo', 'alterna entre MR13 e MR16'],
          ['economiapartida', 'consulta ou altera a economia'],
          ['prorrogacao', 'configura o overtime'],
          ['limitearma', 'consulta, define ou remove limite de arma'],
          ['configurarpausa', 'configura votos e duração das pausas'],
          ['configurarrendicao', 'configura votos de rendição'],
          ['configurarsub', 'configura substituição automática'],
          ['configurardemo', 'configura gravação de demos'],
        ]),
      },
      {
        name: 'MMR, temporada e resultado',
        value: lines([
          ['configurarmmr', 'altera os parâmetros do MMR'],
          ['configurartemporada', 'configura placements e soft reset'],
          ['temporada', 'inicia e gerencia temporadas'],
          ['resultado', 'revisa e publica resultados'],
          ['revert', 'reverte o MMR de resultado incorreto'],
        ]),
      },
    );

    const management = mixEmbed({ color: MIX_COLORS.secondary, title: 'Moderação, políticas e backup' }).addFields(
      {
        name: 'Administração',
        value: lines([
          ['punicao', 'aplica ou remove suspensões'],
          ['configurarpunicao', 'configura punições progressivas'],
          ['configurarnome', 'configura a política de nomes'],
          ['manutencao', 'ativa ou desativa manutenção'],
          ['adicionarservidor', 'adiciona um servidor ao pool'],
          ['editarservidor', 'edita um servidor adicional'],
          ['removerservidor', 'remove um servidor livre'],
          ['listarservidores', 'mostra servidores livres e ocupados'],
          ['manutencaoservidor', 'isola um servidor para manutenção'],
          ['tiposervidor', 'marca cada servidor como Normal ou FPS para a votação'],
          ['testarservidor', 'valida RCON e plugin de um servidor'],
          ['liberarservidor', 'libera manualmente uma reserva travada'],
          ['watchdog', 'configura recuperação e cancelamento de partidas travadas'],
          ['anticheat status/testar/screenshot/caso/revisar/metricas', 'consulta o FusionAC, casos, provas, revisões e métricas; configuração somente em config_anticheat.json'],
          ['relatorios', 'consulta denúncias, provas, punições e recursos'],
          ['restaurarpadrao', 'restaura uma categoria'],
          ['exportarconfig', 'exporta backup seguro'],
          ['importarconfig', 'importa backup preservando credenciais'],
          ['helpadm', 'mostra esta ajuda administrativa'],
        ]),
      },
      { name: 'Observação', value: 'Os comandos administrativos usam as permissões do Discord. Senhas e tokens nunca aparecem nos painéis de ajuda ou auditoria.' },
    );

    await interaction.reply({ embeds: [setup, competition, management], flags: MessageFlags.Ephemeral });
  },
});
