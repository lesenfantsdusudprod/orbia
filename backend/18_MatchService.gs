/**
 * Rapprochement entre opérations bancaires et documents validés.
 * Orbia propose, l'administrateur confirme. Un rapprochement n'est jamais effacé :
 * il est annulé avec un motif. Plusieurs documents par paiement et plusieurs
 * paiements par document sont possibles, sans dépasser aucun des deux montants.
 */
const PAY_OUT_TYPES = Object.freeze(['facture_recue', 'recu', 'note_de_frais']);
const PAY_IN_TYPES = Object.freeze(['facture_emise', 'avoir']);

function setCell_(sheetName, row, column, value) {
  bankSheet_(sheetName).getRange(row, SCHEMA[sheetName].indexOf(column) + 1, 1, 1).setValues([[safeCell_(value)]]);
}

function plainWords_(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
}

function daysBetween_(a, b) {
  return Math.abs(new Date(String(a).slice(0, 10) + 'T00:00:00Z') - new Date(String(b).slice(0, 10) + 'T00:00:00Z')) / 86400000;
}

const MatchService = {
  active_() {
    return readTable_(bankSheet_('Matches'), SCHEMA.Matches).filter((m) => m.status !== 'annule');
  },

  allocated_(matches, key, id) {
    return matches.filter((m) => m[key] === id).reduce((s, m) => s + Number(m.amountCents), 0);
  },

  transaction_(id) {
    const all = BankService.transactions_();
    const index = all.findIndex((t) => t.id === id);
    if (typeof id !== 'string' || index < 0) throw ERR.validation('Cette opération est introuvable.');
    return { tx: all[index], row: index + 2 };
  },

  refreshStatus_(transactionId) {
    const { tx, row } = this.transaction_(transactionId);
    const used = this.allocated_(this.active_(), 'transactionId', transactionId);
    const total = Math.abs(Number(tx.amountCents));
    const status = used === 0 ? 'non_rapproche' : used >= total ? 'rapproche' : 'partiel';
    setCell_('BankTransactions', row, 'status', status);
    return status;
  },

  /** Score sur 100 : montant, proximité de date, fournisseur et numéro retrouvés dans le libellé. */
  score_(tx, doc, docRemaining, txRemaining) {
    let score = 0;
    if (docRemaining === txRemaining) score += 50;
    else if (Number(doc.grossCents) === Math.abs(Number(tx.amountCents))) score += 40;
    if (doc.date) score += Math.max(0, 25 - Math.floor(daysBetween_(doc.date, tx.operationDate) / 3));
    const label = plainWords_(tx.rawLabel);
    if (plainWords_(doc.supplier).some((w) => label.indexOf(w) >= 0)) score += 20;
    if (doc.invoiceNumber && String(tx.rawLabel).toLowerCase().indexOf(String(doc.invoiceNumber).toLowerCase()) >= 0) score += 5;
    return Math.min(score, 100);
  },

  forTransaction(transactionId) {
    const { tx } = this.transaction_(transactionId);
    const matches = this.active_();
    const docs = DocumentService.all_();
    const txRemaining = Math.abs(Number(tx.amountCents)) - this.allocated_(matches, 'transactionId', tx.id);
    const allowed = Number(tx.amountCents) < 0 ? PAY_OUT_TYPES : PAY_IN_TYPES;
    const linked = matches.filter((m) => m.transactionId === tx.id).map((m) => {
      const doc = docs.find((d) => d.id === m.documentId) || {};
      return { id: m.id, documentId: m.documentId, supplier: doc.supplier || doc.fileName || m.documentId, amountCents: Number(m.amountCents) };
    });
    const suggestions = txRemaining <= 0 ? [] : docs
      .filter((d) => d.validationStatus === 'valide' && allowed.indexOf(d.type) >= 0 && d.grossCents !== '')
      .map((d) => {
        const remaining = Number(d.grossCents) - this.allocated_(matches, 'documentId', d.id);
        return { documentId: d.id, supplier: d.supplier, date: d.date, invoiceNumber: d.invoiceNumber, grossCents: Number(d.grossCents), remainingCents: remaining, score: this.score_(tx, d, remaining, txRemaining) };
      })
      .filter((d) => d.remainingCents > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);
    return { remainingCents: txRemaining, linked, suggestions };
  },

  confirm_(data, actor) {
    const { tx } = this.transaction_(data.transactionId);
    const { doc } = DocumentService.find_(data.documentId);
    if (doc.validationStatus !== 'valide') throw ERR.validation('Validez d’abord ce document.');
    const allowed = Number(tx.amountCents) < 0 ? PAY_OUT_TYPES : PAY_IN_TYPES;
    if (allowed.indexOf(doc.type) < 0) throw ERR.validation(Number(tx.amountCents) < 0 ? 'Une sortie d’argent se relie à une facture reçue, un reçu ou une note de frais.' : 'Une entrée d’argent se relie à une facture émise ou à un avoir.');
    const amount = moneyField_(data.amount, 'Montant');
    if (amount === '' || amount <= 0) throw ERR.validation('Montant : indiquez un montant positif.');
    const matches = this.active_();
    const txRemaining = Math.abs(Number(tx.amountCents)) - this.allocated_(matches, 'transactionId', tx.id);
    const docRemaining = Number(doc.grossCents) - this.allocated_(matches, 'documentId', doc.id);
    if (amount > txRemaining) throw ERR.validation('Ce montant dépasse ce qui reste à rapprocher sur l’opération.');
    if (LedgerService.directRefs_()[tx.id]) throw ERR.validation('Cette opération est déjà comptabilisée sans justificatif.');
    if (amount > docRemaining) throw ERR.validation('Ce montant dépasse ce qui reste à payer sur le document.');
    const sheet = bankSheet_('Matches');
    const match = {
      id: 'm_' + Utilities.getUuid().replace(/-/g, '').slice(0, 16),
      transactionId: tx.id, documentId: doc.id, amountCents: amount,
      method: data.score ? 'suggestion' : 'manuel', score: Number(data.score) || '',
      validatedBy: actor, status: 'actif', createdAt: new Date().toISOString(), reason: ''
    };
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, SCHEMA.Matches.length).setValues([SCHEMA.Matches.map((c) => safeCell_(match[c]))]);
    match.transactionStatus = this.refreshStatus_(tx.id);
    return match;
  },

  cancel_(id, reason) {
    const all = readTable_(bankSheet_('Matches'), SCHEMA.Matches);
    const index = all.findIndex((m) => m.id === id && m.status !== 'annule');
    if (typeof id !== 'string' || index < 0) throw ERR.validation('Ce rapprochement est introuvable.');
    if (LedgerService.hasEntryFor_('match:' + id)) throw ERR.validation('Une écriture comptable utilise ce rapprochement : contrepassez-la d’abord.');
    setCell_('Matches', index + 2, 'status', 'annule');
    setCell_('Matches', index + 2, 'reason', reason);
    this.refreshStatus_(all[index].transactionId);
    return all[index];
  }
};
