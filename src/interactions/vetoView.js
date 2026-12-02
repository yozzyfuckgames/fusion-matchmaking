import { ActionRowBuilder, StringSelectMenuBuilder } from 'discord.js';
import { nextVetoStep } from '../maps/vetoRules.js';
import { mixEmbed, MIX_COLORS } from '../ui/theme.js';
import { discordDeadline } from '../matches/stageDeadlines.js';

export function buildVetoMessage(match) {
  const step = match.state === 'MAP_VETO' ? nextVetoStep(match) : null;
  const used = new Set(match.veto.map((entry) => entry.gameMapName));
  const available = match.mapPool.filter((map) => !used.has(map.gameMapName));
  const history = match.veto.map((entry) => `**${entry.action}** · \`${entry.gameMapName}\` · <@${entry.captainId}>${entry.automatic ? ' · automático' : ''}`).join('\n') || 'Aguardando a primeira escolha.';
  const deadline = step && match.vetoDeadlineAt ? `\nPrazo: <t:${discordDeadline(match.vetoDeadlineAt)}:R>.` : '';
  const embed = mixEmbed({ color: step ? MIX_COLORS.purple : MIX_COLORS.success, title: `${match.id} · Veto de mapas` })
    .setDescription(step ? `Capitão da vez: <@${match.captains[step.captainIndex]}>\nAção: **${step.action === 'BAN' ? 'BANIR' : 'ESCOLHER'}**${deadline}` : `Mapas definidos: ${match.maps.map((map) => `**${map.displayName}**`).join(' · ')}`)
    .addFields({ name: 'Histórico do veto', value: history });
  if (!step) return { embeds: [embed], components: [] };
  const menu = new StringSelectMenuBuilder().setCustomId(`veto:act:${match.id}`).setPlaceholder(`${step.action === 'BAN' ? 'Banir' : 'Escolher'} um mapa`)
    .addOptions(available.slice(0, 25).map((map) => ({ label: map.displayName, description: map.gameMapName, value: map.gameMapName })));
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
}
