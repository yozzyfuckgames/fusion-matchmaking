import { configStore } from '../storage/configStore.js';
import { punishmentStore } from '../storage/punishmentStore.js';
import { reportStore } from '../storage/reportStore.js';

const allowedStatuses = new Set(['ABERTO', 'EM_ANALISE', 'RESOLVIDO', 'REJEITADO']);

async function nextId(config) {
  let sequence;
  await config.update((current) => {
    current.reportSequence = Number(current.reportSequence ?? 0) + 1;
    sequence = current.reportSequence;
    return current;
  });
  return `REPORT-${String(sequence).padStart(6, '0')}`;
}

export function createReportService({ reports = reportStore, punishments = punishmentStore, config = configStore, now = () => new Date() } = {}) {
  return Object.freeze({
    async create({ guildId, reporterId, targetId, matchId, reason, evidence }) {
      const timestamp = now().toISOString();
      const report = { id: await nextId(config), guildId, reporterId, targetId, matchId, reason, status: 'ABERTO',
        evidence: evidence ? [{ value: evidence, authorId: reporterId, createdAt: timestamp }] : [], appeals: [],
        history: [{ type: 'CRIADO', authorId: reporterId, createdAt: timestamp }], createdAt: timestamp, updatedAt: timestamp };
      await reports.save(report);
      return report;
    },
    async get(id) { return reports.get(String(id).toUpperCase()); },
    async list(guildId, status = null) {
      return (await reports.getAll()).filter((entry) => entry.guildId === guildId && (!status || entry.status === status)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async appeal({ id, authorId, text, evidence }) {
      return reports.transact((records) => {
        const report = records[String(id).toUpperCase()];
        if (!report) throw new Error('Relatório não encontrado.');
        if (report.targetId !== authorId) throw new Error('Somente o jogador denunciado pode enviar recurso.');
        const createdAt = now().toISOString();
        report.appeals.push({ authorId, text, evidence: evidence || null, createdAt });
        report.status = 'EM_ANALISE'; report.updatedAt = createdAt;
        report.history.push({ type: 'RECURSO', authorId, createdAt });
        return structuredClone(report);
      });
    },
    async update({ id, adminId, status, note }) {
      if (!allowedStatuses.has(status)) throw new Error('Status administrativo inválido.');
      return reports.transact((records) => {
        const report = records[String(id).toUpperCase()];
        if (!report) throw new Error('Relatório não encontrado.');
        const createdAt = now().toISOString();
        report.status = status; report.updatedAt = createdAt;
        report.history.push({ type: 'STATUS', adminId, status, note: note || null, createdAt });
        return structuredClone(report);
      });
    },
    async details(id) {
      const report = await reports.get(String(id).toUpperCase());
      if (!report) return null;
      const punishment = await punishments.get(report.targetId);
      return { report, punishmentHistory: punishment?.history ?? [] };
    },
  });
}

export const reportService = createReportService();
