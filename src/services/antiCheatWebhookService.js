import { antiCheatConfigStore } from '../storage/antiCheatConfigStore.js';
import { antiCheatEvidenceStore } from '../storage/antiCheatEvidenceStore.js';
import { gameServerService } from './gameServerService.js';
import { serverPoolService } from './serverPoolService.js';
import { completeAntiCheatEvent, recordAntiCheatHealth, registerAntiCheatEvent } from './antiCheatCaseService.js';

let timer = null;
let running = false;

export function validDiscordWebhook(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && ['discord.com', 'discordapp.com'].includes(url.hostname)
      && /^\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+$/.test(url.pathname);
  } catch { return false; }
}

async function postWebhook(settings, payload) {
  const webhookUrl = settings.webhookUrl?.trim() ?? '';
  if (!validDiscordWebhook(webhookUrl)) throw new Error('Webhook do anticheat inválido.');
  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: String(settings.webhookUsername || 'Fusion Anti-Cheat').slice(0, 80), avatar_url: null, ...payload }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Webhook respondeu HTTP ${response.status}.`);
}

function evidenceId(serverId, event) { return `${serverId}:${event.sequence}:${event.timestamp}`; }

function eventEmbed(server, event, settings, caseRecord, suppressedBefore = 0) {
  const occurredAt = new Date(event.timestamp * 1000).toISOString();
  const isBan = event.eventType === 'BAN';
  const duration = event.banMinutes === 0 ? 'Permanente' : Number.isFinite(event.banMinutes) && event.banMinutes > 0 ? `${event.banMinutes} minuto(s)` : 'Não se aplica';
  return {
    color: isBan ? 0x992d22 : 0xfee75c,
    title: `${isBan ? '⛔ Ban do anticheat' : '⚠️ Acusação anticheat'} · ${event.detector}`,
    description: isBan
      ? `Caso **${caseRecord.id}** · evento **${evidenceId(server.id, event)}**. O módulo **${event.module}** ${event.banApplied ? 'aplicou' : 'tentou aplicar, mas não confirmou'} o ban.`
      : `Caso **${caseRecord.id}** · evento **${evidenceId(server.id, event)}**, acusado automaticamente pelo módulo **${event.module}**.`,
    fields: [
      { name: 'Jogador', value: `${event.playerName}\nSteam2: \`${event.steamId}\`\nSteam64: \`${event.steamId64}\``, inline: true },
      { name: 'Servidor', value: `${server.name}\nMapa: **${event.gameMapName}**`, inline: true },
      { name: isBan ? 'Ban' : 'Classificação', value: isBan
        ? `Aplicado: **${event.banApplied ? 'Sim' : 'Não'}**\nDuração: **${duration}**\nSistema: **${event.banBackend || 'não informado'}**`
        : `Módulo: **${event.module}**\nTipo: **acusação/detecção**\nBan neste evento: **Não**`, inline: true },
      { name: 'Confiança do caso', value: `**${caseRecord.confidence}% · ${caseRecord.confidenceLevel}**\nReincidências: **${caseRecord.recurrence}**\nEventos: **${caseRecord.eventIds.length}**`, inline: true },
      { name: 'Prova técnica', value: [
        event.matchId ? `Partida: **${event.matchId}**` : null,
        event.demoFile ? `Demo: \`${event.demoFile}\`` : 'Demo: **não identificada**',
        `Trecho: ticks **${event.tickStart ?? event.demoTick}–${event.tickEnd ?? event.demoTick}** (detecção em ${event.demoTick})`,
        settings.includeWeapon !== false ? `Arma: **${event.weapon}**` : null,
        settings.includePosition !== false ? `Posição: \`${event.position}\`` : null,
        settings.includeViewAngles !== false ? `Mira: \`${event.angles}\`` : null,
      ].filter(Boolean).join('\n') },
      { name: isBan ? 'Motivo do ban' : 'Detalhe da acusação', value: String(event.detail || 'Sem detalhe adicional.').slice(0, 1024) },
      suppressedBefore > 0 ? { name: 'Resumo antispam', value: `**${suppressedBefore}** evento(s) repetido(s) foram agrupados desde o último aviso.` } : null,
    ].filter(Boolean),
    timestamp: occurredAt,
    footer: { text: isBan ? 'FusionAC · ban registrado pelo servidor' : 'FusionAC · acusação exige revisão' },
  };
}

function healthEmbed(server, alert) {
  const labels = { DOWN: '🔴 Anticheat sem resposta', RECOVERED: '🟢 Anticheat recuperado', CONFIG_CHANGED: '🟠 Configuração do anticheat alterada', DISABLED: '🟠 Módulo anticheat desativado' };
  return { color: alert.type === 'RECOVERED' ? 0x57f287 : alert.type === 'DOWN' ? 0xed4245 : 0xfee75c,
    title: labels[alert.type] ?? 'Estado do anticheat', description: alert.message,
    fields: [{ name: 'Servidor', value: `${server.name} · \`${server.id}\`` },
      alert.health ? { name: 'Estado', value: `Versão: **${alert.health.version ?? 'desconhecida'}**\nLilac: **${alert.health.lilacEnabled ? 'ativo' : 'desativado'}** · Cow: **${alert.health.cowEnabled ? 'ativo' : 'desativado'}**\nAção: **${alert.health.action ?? '?'}**` } : null].filter(Boolean),
    timestamp: new Date().toISOString(), footer: { text: 'FusionAC Watchdog' } };
}

async function advanceCursor(serverId, sequence) {
  await antiCheatEvidenceStore.update((state) => {
    state.cursors ??= {};
    state.cursors[serverId] = Math.max(Number(state.cursors[serverId] ?? 0), sequence);
    return state;
  });
}

export async function pollAntiCheatEvidence() {
  const settings = await antiCheatConfigStore.read();
  if (settings.enabled !== true) return { polled: 0, delivered: 0 };
  if (!validDiscordWebhook(settings.webhookUrl)) throw new Error('Configure data/config_anticheat.json com um webhook válido.');
  const state = await antiCheatEvidenceStore.read();
  const servers = (await serverPoolService.list()).filter((server) => server.enabled !== false && !server.maintenance);
  let delivered = 0;
  for (const server of servers) {
    const cursor = Number(state.cursors?.[server.id] ?? 0);
    let batch;
    try { batch = await gameServerService.forServer(server.id).pollAntiCheatEvidence(cursor); }
    catch (error) {
      const alert = await recordAntiCheatHealth(server, { ok: false, error: error.message }, settings);
      if (alert) await postWebhook(settings, { embeds: [healthEmbed(server, alert)] });
      console.warn(`[FusionAC] ${server.name}: ${error.message}`); continue;
    }
    if (!batch.available) {
      const alert = await recordAntiCheatHealth(server, { ok: false, error: 'Plugin não retornou FUSIONAC_POLL_END.' }, settings);
      if (alert) await postWebhook(settings, { embeds: [healthEmbed(server, alert)] });
      continue;
    }
    const healthAlert = await recordAntiCheatHealth(server, { ok: true, health: batch.health }, settings);
    if (healthAlert) await postWebhook(settings, { embeds: [healthEmbed(server, healthAlert)] });
    if (batch.latestSequence < cursor) {
      batch = await gameServerService.forServer(server.id).pollAntiCheatEvidence(0);
    }
    for (const event of batch.events.sort((a, b) => a.sequence - b.sequence)) {
      if ((event.eventType === 'BAN' && settings.includeBans === false)
        || (event.eventType !== 'BAN' && settings.includeAccusations === false)) {
        await advanceCursor(server.id, event.sequence);
        continue;
      }
      const registered = await registerAntiCheatEvent(server, event, settings);
      if (registered.shouldNotify) {
        await postWebhook(settings, { embeds: [eventEmbed(server, registered.event, settings, registered.caseRecord, registered.suppressedBefore)] });
        delivered += 1;
      }
      await completeAntiCheatEvent(server.id, event, registered.shouldNotify);
    }
  }
  return { polled: servers.length, delivered };
}

export async function attachScreenshotEvidence({ eventId, attachment, adminId, note }) {
  const settings = await antiCheatConfigStore.read();
  if (!validDiscordWebhook(settings.webhookUrl)) throw new Error('Webhook do anticheat não configurado em data/config_anticheat.json.');
  if (settings.allowScreenshotAttachments === false) throw new Error('Anexos de screenshot estão desativados em config_anticheat.json.');
  if (!attachment?.url || !String(attachment.contentType ?? '').startsWith('image/')) throw new Error('Anexe uma imagem PNG, JPG ou WEBP.');
  const state = await antiCheatEvidenceStore.read();
  const event = state.events?.[eventId];
  if (!event) throw new Error('Evento anticheat não encontrado no histórico local do bot.');
  const screenshot = { url: attachment.url, name: attachment.name, adminId, note: note || null, createdAt: new Date().toISOString() };
  await postWebhook(settings, { embeds: [{ color: 0x5865f2, title: `📷 Screenshot anexada · ${eventId}`, description: note || 'Prova visual adicionada para revisão administrativa.', image: { url: attachment.url }, fields: [{ name: 'Jogador', value: `${event.playerName} · \`${event.steamId64}\`` }], timestamp: screenshot.createdAt }] });
  await antiCheatEvidenceStore.update((current) => {
    current.events[eventId].screenshots ??= [];
    current.events[eventId].screenshots.push(screenshot);
    return current;
  });
  return screenshot;
}

export async function publishAntiCheatReview(caseRecord) {
  const settings = await antiCheatConfigStore.read();
  if (!validDiscordWebhook(settings.webhookUrl)) return false;
  const review = caseRecord.reviews.at(-1);
  await postWebhook(settings, { embeds: [{ color: review.decision === 'FALSE_POSITIVE' ? 0x57f287 : 0x5865f2,
    title: `🧾 Revisão administrativa · ${caseRecord.id}`,
    description: `Caso marcado como **${review.decision}** por <@${review.adminId}>.`,
    fields: [{ name: 'Jogador', value: `${caseRecord.playerName}\n\`${caseRecord.steamId64}\`` },
      { name: 'Confiança', value: `${caseRecord.confidence}% · ${caseRecord.confidenceLevel}`, inline: true },
      { name: 'Observação', value: String(review.note || 'Sem observação.').slice(0, 1024) }],
    timestamp: review.createdAt, footer: { text: 'FusionAC · histórico de revisão' } }] });
  return true;
}

export function startAntiCheatWebhookMonitor(intervalMs = null) {
  if (timer) return timer;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await pollAntiCheatEvidence(); }
    catch (error) { console.warn(`[FusionAC] Monitor: ${error.message}`); }
    finally {
      running = false;
      const settings = await antiCheatConfigStore.read().catch(() => ({ pollSeconds: 5 }));
      const delay = intervalMs ?? Math.max(3, Math.min(60, Number(settings.pollSeconds) || 5)) * 1000;
      timer = setTimeout(() => void tick(), delay);
      timer.unref();
    }
  };
  void tick();
  return true;
}

export function stopAntiCheatWebhookMonitor() {
  if (timer) clearTimeout(timer);
  timer = null;
}
