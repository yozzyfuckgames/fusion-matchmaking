export const mapsForFormat = Object.freeze({ MD1: 1, MD3: 3, MD5: 5 });

export function nextVetoStep(match) {
  const mapCount = mapsForFormat[match.format];
  if (!mapCount) throw new Error('Formato da partida não definido.');
  const banned = match.veto.filter((entry) => entry.action === 'BAN').length;
  const picked = match.veto.filter((entry) => entry.action === 'PICK').length;
  const used = new Set(match.veto.map((entry) => entry.gameMapName)).size;
  const available = Math.max(0, (match.mapPool?.length ?? 0) - used);

  // Padrão competitivo FACEIT/EPT. MD1 bane até restar um mapa.
  if (match.vetoConfig?.banFirst !== false) {
    if (match.format === 'MD1') {
      if (available > mapCount) return { action: 'BAN', captainIndex: banned % 2 };
      return null;
    }

    // MD3: A ban, B ban, A pick, B pick, bans finais e decider.
    // MD5: A ban, B ban, quatro picks alternados e decider.
    if (banned < 2 && available > mapCount) return { action: 'BAN', captainIndex: banned % 2 };
    const picksBeforeDecider = mapCount - 1;
    if (picked < picksBeforeDecider && available > 1) return { action: 'PICK', captainIndex: picked % 2 };
    if (available > 1) return { action: 'BAN', captainIndex: (banned - 2) % 2 };
    return null;
  }

  // No modo de escolha direta, cada capitão escolhe alternadamente.
  if (picked < mapCount && available > 0) return { action: 'PICK', captainIndex: picked % 2 };
  return null;
}
