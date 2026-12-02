import { ActionRowBuilder, StringSelectMenuBuilder } from 'discord.js';
import { mixEmbed, MIX_COLORS } from '../ui/theme.js';
import { playerStore } from '../storage/playerStore.js';
import { draftTurnIndex } from '../matches/draftService.js';

export async function buildDraftMessage(match) {
  const selected = new Set([...match.teams.team1, ...match.teams.team2]);
  const available = match.players.filter((id) => !selected.has(id));
  const complete = match.state !== 'DRAFT';
  const turn = draftTurnIndex(match);
  const embed = mixEmbed({ color: complete ? MIX_COLORS.success : MIX_COLORS.primary, title: `${match.id} · Draft` })
    .setDescription(complete ? 'Times definidos. O veto será aberto na sala da partida.' : `É a vez de <@${match.captains[turn]}> escolher. Ao selecionar alguém de uma party, todos os membros entram juntos no mesmo time.`)
    .addFields(
      { name: `Time 1 · <@${match.captains[0]}>`, value: match.teams.team1.map((id) => `<@${id}>`).join('\n'), inline: true },
      { name: `Time 2 · <@${match.captains[1]}>`, value: match.teams.team2.map((id) => `<@${id}>`).join('\n'), inline: true },
    );
  if (complete) return { embeds: [embed], components: [] };
  const names = Object.fromEntries(await Promise.all(available.map(async (id) => {
    const profile = await playerStore.get(id);
    return [id, profile?.displayName ?? 'Jogador'];
  })));
  const menu = new StringSelectMenuBuilder().setCustomId(`draft:pick:${match.id}`)
    .setPlaceholder('Escolha o próximo jogador ou party').addOptions(available.slice(0, 25).map((id) => {
      const group = (match.partyGroups ?? []).find((entry) => entry.memberIds.includes(id));
      const suffix = group ? ` · party com ${group.memberIds.length}` : '';
      return { label: `${names[id]}${suffix}`.slice(0, 100), value: id };
    }))
    .setMinValues(1).setMaxValues(1);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
}
