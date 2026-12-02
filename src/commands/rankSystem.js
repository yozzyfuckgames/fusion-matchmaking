import { SlashCommandBuilder } from 'discord.js';
import { faceitLevelRanges } from '../stats/faceitLevels.js';
import { mixEmbed, MIX_COLORS } from '../ui/theme.js';

export const rankSystemCommand = Object.freeze({
  data: new SlashCommandBuilder().setName('sistemaelo').setDescription('Explica o cálculo de ELO e os níveis MIX.'),
  async execute(interaction) {
    const ranges = faceitLevelRanges.map((range) => `**Level ${range.level}** — ${range.min} a ${Number.isFinite(range.max) ? range.max : 'mais'} ELO`).join('\n');
    const embed = mixEmbed({ color: MIX_COLORS.primary, title: 'Sistema ranqueado MIX' })
      .setDescription('Toda partida ranqueada altera o ELO e determina o Level do jogador. Todos começam com 1000 ELO.')
      .addFields(
        { name: 'Partidas de colocação', value: 'O ELO e o Level ficam ocultos durante 10 partidas. Na primeira colocação, o maior resultado possível é Level 4. A fórmula por partida continua a mesma.' },
        { name: 'Nova temporada', value: 'Antes das 10 novas colocações ocorre um soft reset. Jogadores ativos e em boa forma começam perto do Level anterior; jogadores com baixa atividade começam aproximadamente um Level abaixo. Level 10 recebe compressão maior.' },
        { name: 'Níveis e faixas de ELO', value: ranges },
        { name: 'Cálculo FACEIT', value: 'O sistema compara a média de ELO dos dois times e calcula a probabilidade esperada com K 50. Em times equilibrados, a vitória vale +25 e a derrota -25. Vencer um time mais forte rende mais; vencer um time mais fraco rende menos.' },
        { name: 'Sem modificadores', value: 'K/D, MVP, dano, diferença de rounds, rendição e abandono não aumentam nem diminuem o ELO da partida. Essas informações continuam nas estatísticas e nas punições, mas não entram no cálculo.' },
        { name: 'Limites', value: 'Vencedores ganham pelo menos 1 ELO e perdedores perdem pelo menos 1 ELO. O ELO mínimo padrão é 100.' },
      );
    await interaction.reply({ embeds: [embed] });
  },
});
