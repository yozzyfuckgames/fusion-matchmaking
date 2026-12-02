import { ActionRowBuilder, StringSelectMenuBuilder } from 'discord.js';

import { playerStore } from '../storage/playerStore.js';
import { mixEmbed, MIX_COLORS } from '../ui/theme.js';
import { discordDeadline } from '../matches/stageDeadlines.js';

export async function buildCaptainVoteMessage(match) {
  const votes = match.captainVotes ?? {};
  const counts = Object.fromEntries(match.players.map((id) => [id, 0]));
  Object.values(votes).forEach((id) => { if (id in counts) counts[id] += 1; });
  const profiles = Object.fromEntries(await Promise.all(match.players.map(async (id) => [id, await playerStore.get(id)])));
  const options = match.players.map((id) => ({
    label: (profiles[id]?.displayName ?? 'Jogador').slice(0, 100),
    description: `${counts[id]} voto(s)`,
    value: id,
  }));
  const ranking = [...match.players]
    .sort((a, b) => counts[b] - counts[a] || String(profiles[a]?.displayName ?? '').localeCompare(String(profiles[b]?.displayName ?? ''), 'pt-BR'))
    .map((id) => `<@${id}> — **${counts[id]}** voto(s)`)
    .join('\n');
  const deadline = match.captainVoteDeadlineAt ? `\nPrazo: <t:${discordDeadline(match.captainVoteDeadlineAt)}:R>.` : '';
  const embed = mixEmbed({ color: MIX_COLORS.primary, title: `${match.id} · Votação de capitães` })
    .setDescription(`Votos: **${Object.keys(votes).length} de ${match.players.length}**\nCada jogador escolhe um candidato. Os dois mais votados serão os capitães.${deadline}`)
    .addFields({ name: 'Candidatos', value: ranking });
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`captain:vote:${match.id}`)
    .setPlaceholder('Escolha seu capitão')
    .addOptions(options.slice(0, 25));
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
}
