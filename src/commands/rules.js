import { SlashCommandBuilder } from 'discord.js';

import { configStore } from '../storage/configStore.js';
import { mixEmbed, MIX_COLORS } from '../ui/theme.js';

function formatMinutes(minutes) {
  if (minutes >= 1440 && minutes % 1440 === 0) return `${minutes / 1440} dia(s)`;
  if (minutes >= 60 && minutes % 60 === 0) return `${minutes / 60} hora(s)`;
  return `${minutes} minuto(s)`;
}

function punishmentSchedule(values = []) {
  return values.length > 0 ? values.map(formatMinutes).join(' → ') : 'definida pela administração';
}

function weaponRules(limits = {}) {
  const entries = Object.entries(limits).filter(([, limit]) => Number.isInteger(limit) && limit > 0);
  if (entries.length === 0) return 'Sem limite especial de armas.';
  return entries.map(([weapon, limit]) => `${weapon.toUpperCase()}: máximo de ${limit} por time`).join('; ');
}

export const listRulesCommand = Object.freeze({
  data: new SlashCommandBuilder()
    .setName('listarregras')
    .setDescription('Mostra o regulamento competitivo completo do matchmaking MIX.'),

  async execute(interaction) {
    const config = await configStore.get();
    const queueSize = config.queueSize ?? 10;
    const playersPerTeam = Math.max(1, Math.floor(queueSize / 2));
    const format = config.competitiveFormat ?? 'MR16';
    const regulationRounds = format === 'MR16' ? 15 : 12;
    const winRounds = regulationRounds + 1;
    const pause = config.pause ?? {};
    const substitution = config.substitution ?? {};
    const forfeit = config.forfeit ?? {};
    const overtime = config.overtime ?? {};
    const punishments = config.punishments ?? {};

    const general = mixEmbed({
      color: MIX_COLORS.primary,
      title: 'Regulamento do matchmaking MIX',
      description: 'Ao entrar na fila, o jogador aceita este regulamento e se compromete a disputar a partida de forma justa até sua conclusão.',
    }).addFields(
      {
        name: '1. Conta, identidade e elegibilidade',
        value: [
          'Use somente sua própria conta e seu nome competitivo cadastrado. O nome no servidor deve corresponder ao registro feito com /mudarnome.',
          'É proibido compartilhar contas, se passar por outra pessoa ou usar outra conta para fugir de punição, manipular partidas ou receber vantagem.',
          `O jogador deve estar disponível para entrar no servidor em até ${config.waitingPlayersTimeoutMinutes ?? 10} minutos.`,
        ].join('\n'),
      },
      {
        name: '2. Fila, lobby e veto',
        value: [
          `A fila padrão é ${playersPerTeam}v${playersPerTeam}. Entrar nela representa compromisso com a partida completa.`,
          `Permanecer na call da fila é ${config.requireVoiceChannel ? 'obrigatório' : 'opcional'} enquanto a fila estiver aberta.`,
          'Não atrase intencionalmente a fila, o ready, a escolha de times ou o veto. Capitães devem realizar suas escolhas dentro do prazo.',
          'Combinar votos, times ou mapas para obter vantagem indevida é proibido.',
        ].join('\n'),
      },
      {
        name: '3. Integridade competitiva e anticheat',
        value: [
          'É proibido usar cheats, hacks, loaders, drivers, automações ou qualquer programa que forneça informação ou vantagem não disponível aos demais jogadores.',
          'Macros e scripts de recoil, bunny-hop, rapid-fire ou ações automatizadas com vantagem competitiva não são permitidos.',
          'É proibido explorar bugs de mapa ou jogo, remover texturas ou fumaça, alterar arquivos para obter visão indevida ou contornar proteções do servidor.',
          'Ghosting, stream sniping, compartilhamento de tela para vantagem, informações externas, boosting, match fixing e manipulação de ELO são proibidos.',
        ].join('\n'),
      },
      {
        name: '4. Comunicação e comportamento',
        value: [
          'Trate jogadores e administração com respeito. Ofensas, ameaças, assédio, discriminação e discurso de ódio não são tolerados.',
          'Não faça spam, flood, provocações excessivas ou uso abusivo do microfone e dos comandos de rádio.',
          'A comunicação útil de jogo é obrigatória quando possível. O silêncio deliberado para prejudicar o time também pode ser considerado antijogo.',
          'Fingir ser administrador, ameaçar punições falsas ou alegar vantagens com a staff é proibido.',
        ].join('\n'),
      },
    );

    const match = mixEmbed({ color: MIX_COLORS.info, title: 'Conduta e andamento da partida' }).addFields(
      {
        name: '5. Antijogo e griefing',
        value: [
          'É proibido ficar AFK de propósito, entregar rounds, recusar objetivos, revelar posições ao adversário ou jogar deliberadamente abaixo da capacidade para perder.',
          'Não bloqueie companheiros, não cause team kill ou dano proposital, não cegue aliados intencionalmente e não roube armas destinadas a outro jogador.',
          'Não sabote pausas, rendições, o round faca ou a troca de lados. Todos devem participar ativamente do round faca.',
        ].join('\n'),
      },
      {
        name: '6. Formato da partida',
        value: [
          `Formato atual: ${format}. Os lados trocam após ${regulationRounds} rounds e vence quem alcançar ${winRounds}.`,
          overtime.enabled === false
            ? 'Prorrogação desativada.'
            : `Em ${regulationRounds}-${regulationRounds} começa a prorrogação MR${overtime.roundsPerSide ?? 3} por lado.`,
          `Limites atuais: ${weaponRules(config.weaponLimits)}`,
        ].join('\n'),
      },
      {
        name: '7. Ready e início',
        value: [
          'Em TR ou CT, use `.r`, `.ready` ou `.pronto`. Para cancelar, use `.unready` ou `.ur`. Espectadores não contam.',
          'Não marque ready se não estiver preparado para jogar. A ausência depois da confirmação pode gerar punição.',
        ].join('\n'),
      },
      {
        name: '8. Pausas, desconexões e substituições',
        value: [
          `A pausa exige ${pause.votesRequired ?? 3} votos do time. Cada time possui ${pause.pausesPerTeam ?? 3} pausas de ${pause.durationSeconds ?? 30}s.`,
          `Uma desconexão gera pausa automática de até ${pause.reconnectSeconds ?? 300}s. O jogador deve tentar retornar imediatamente.`,
          substitution.enabled === false
            ? 'Substituição automática desativada.'
            : `Após ${substitution.delayMinutes ?? 5} minuto(s), o bot pode abrir uma vaga de substituição.`,
        ].join('\n'),
      },
      {
        name: '9. Rendição, abandono e resultado',
        value: [
          `A rendição por \`.ff\` ou \`.render\` exige ${forfeit.fullTeamVotes ?? 5} votos com o time completo ou ${forfeit.shortTeamVotes ?? 4} quando falta um jogador.`,
          'Sair sem autorização não cancela a partida. Estatísticas já registradas são preservadas e o abandono pode afetar a punição e o ELO.',
          'O placar enviado pelo plugin é o resultado oficial. Correções dependem de análise administrativa dos registros e da demo.',
        ].join('\n'),
      },
    );

    const enforcement = mixEmbed({ color: MIX_COLORS.secondary, title: 'Denúncias e punições' }).addFields(
      {
        name: '10. Denúncias e evidências',
        value: [
          'Use /reportar com o jogador, Match ID, motivo e evidência. Informe rounds e momentos específicos sempre que possível.',
          'Screenshots, vídeos, logs e demos podem ser usados pela administração. Não provoque alguém para fabricar uma denúncia.',
          'Denúncia falsa, manipulada ou enviada para perseguir outro jogador também é infração.',
        ].join('\n'),
      },
      {
        name: '11. Punições progressivas',
        value: [
          `Infrações gerais: ${punishmentSchedule(punishments.generalMinutes)}.`,
          `Team kill: ${punishmentSchedule(punishments.teamKillMinutes)}.`,
          `Abandono: ${punishmentSchedule(punishments.abandonmentMinutes)}.`,
          'A reincidência aumenta a punição. A gravidade, a intenção, o histórico e as evidências podem justificar uma penalidade maior.',
        ].join('\n'),
      },
      {
        name: '12. Medidas administrativas',
        value: [
          'As medidas podem incluir advertência, suspensão da fila, remoção da partida, ajuste ou reversão de resultado e bloqueio temporário ou permanente.',
          'Cheat, evasão de punição, match fixing e violações graves podem resultar em bloqueio imediato, sem seguir a progressão comum.',
          'Situações não descritas literalmente podem ser punidas quando violarem a integridade competitiva, a segurança ou o princípio de jogo justo.',
        ].join('\n'),
      },
      {
        name: 'Resumo',
        value: 'Jogue para vencer, coopere com seu time, cumpra os prazos, permaneça até o fim e não obtenha vantagem externa. Em caso de problema técnico, registre evidências e procure a administração.',
      },
    );

    await interaction.reply({ embeds: [general, match, enforcement] });
  },
});
