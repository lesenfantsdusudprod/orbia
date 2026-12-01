/**
 * Moteur comptable en partie double. Montants en centimes entiers.
 * Brouillon → validé : une écriture validée reçoit un numéro définitif et ne change
 * plus. Toute correction passe par une contrepassation, elle-même tracée.
 * Les propositions automatiques restent des brouillons à contrôler.
 */
const LEDGER_JOURNALS = Object.freeze({ BQ: 'Banque', AC: 'Achats', VE: 'Ventes', OD: 'Opérations diverses' });
const CHART_VERSION = 'PCG-orbia-1';
const CHART_SEED = Object.freeze([
  ['101', 'Capital'], ['164', 'Emprunts auprès des établissements de crédit'], ['2183', 'Matériel de bureau et informatique'],
  ['401', 'Fournisseurs'], ['411', 'Clients'], ['421', 'Personnel, rémunérations dues'], ['431', 'Sécurité sociale'],
  ['44551', 'TVA à décaisser'], ['44562', 'TVA déductible sur immobilisations'], ['44566', 'TVA déductible sur autres biens et services'],
  ['44567', 'Crédit de TVA à reporter'], ['44571', 'TVA collectée'], ['455', 'Associés, comptes courants'],
  ['467', 'Autres comptes débiteurs ou créditeurs'], ['471', 'Compte d’attente'], ['512', 'Banque'], ['580', 'Virements internes'],
  ['604', 'Achats d’études et prestations de services'], ['6061', 'Fournitures non stockables'], ['6064', 'Fournitures administratives'],
  ['611', 'Sous-traitance générale'], ['613', 'Locations'], ['616', 'Primes d’assurance'], ['622', 'Honoraires'],
  ['623', 'Publicité, publications'], ['6251', 'Voyages et déplacements'], ['6256', 'Missions'], ['6257', 'Réceptions'],
  ['626', 'Frais postaux et télécommunications'], ['627', 'Services bancaires'], ['641', 'Rémunérations du personnel'],
  ['645', 'Charges de sécurité sociale'], ['6811', 'Dotations aux amortissements'], ['706', 'Prestations de services'],
  ['7088', 'Produits des activités annexes'], ['74', 'Subventions d’exploitation'], ['758', 'Produits divers de gestion courante']
]);

function accountType_(number) {
  const first = String(number)[0];
  return first === '6' ? 'charge' : first === '7' ? 'produit' : 'bilan';
}

const ledgerReady_ = () => Boolean(storageProps_().getProperty(PROP.SPREADSHEET_ID));

const LedgerService = {
  accounts() {
    if (!ledgerReady_()) return [];
    const sheet = bankSheet_('ChartOfAccounts');
    let rows = readTable_(sheet, SCHEMA.ChartOfAccounts);
    if (!rows.length) {
      const seed = CHART_SEED.map(([a, l]) => [a, l, accountType_(a), CHART_VERSION, true].map(safeCell_));
      sheet.getRange(2, 1, seed.length, SCHEMA.ChartOfAccounts.length).setValues(seed);
      rows = readTable_(sheet, SCHEMA.ChartOfAccounts);
    }
    return rows.map((r) => ({ account: String(r.account), label: r.label, type: r.type, active: r.active === true || r.active === 'TRUE' || r.active === 'true' }))
      .sort((a, b) => (a.account < b.account ? -1 : 1));
  },

  addAccount_(data) {
    const account = cleanString_(data.account, 'Numéro de compte', 8);
    if (!/^[1-7]\d{1,7}$/.test(account)) throw ERR.validation('Numéro de compte : 2 à 8 chiffres, commençant par 1 à 7.');
    const label = cleanString_(data.label, 'Intitulé', 80);
    if (!label) throw ERR.validation('Indiquez l’intitulé du compte.');
    if (this.accounts().some((a) => a.account === account)) throw ERR.validation('Ce compte existe déjà.');
    const sheet = bankSheet_('ChartOfAccounts');
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, SCHEMA.ChartOfAccounts.length).setValues([[account, label, accountType_(account), CHART_VERSION, true].map(safeCell_)]);
    return { account, label };
  },

  rawEntries_() {
    return readTable_(bankSheet_('JournalEntries'), SCHEMA.JournalEntries);
  },

  rawLines_() {
    return readTable_(bankSheet_('JournalLines'), SCHEMA.JournalLines).map((l) => Object.assign(l, { account: String(l.account), debitCents: Number(l.debitCents) || 0, creditCents: Number(l.creditCents) || 0 }));
  },

  hasEntryFor_(ref) {
    return this.rawEntries_().some((e) => e.documentRef === ref && e.status !== 'abandonne');
  },

  /** Contrôles communs : comptes connus, une seule colonne par ligne, débit = crédit. */
  checkLines_(lines) {
    if (!Array.isArray(lines) || lines.length < 2 || lines.length > 50) throw ERR.validation('Une écriture compte de 2 à 50 lignes.');
    const known = {};
    this.accounts().forEach((a) => { if (a.active) known[a.account] = true; });
    let debit = 0;
    let credit = 0;
    lines.forEach((l, i) => {
      if (!known[l.account]) throw ERR.validation('Ligne ' + (i + 1) + ' : compte inconnu.');
      if (!Number.isSafeInteger(l.debitCents) || !Number.isSafeInteger(l.creditCents) || l.debitCents < 0 || l.creditCents < 0 || (l.debitCents > 0) === (l.creditCents > 0)) {
        throw ERR.validation('Ligne ' + (i + 1) + ' : indiquez soit un débit, soit un crédit.');
      }
      debit += l.debitCents;
      credit += l.creditCents;
    });
    if (debit !== credit) throw ERR.validation('Écriture déséquilibrée : débit ' + debit / 100 + ' €, crédit ' + credit / 100 + ' €.');
  },

  write_(entry, lines) {
    const entries = bankSheet_('JournalEntries');
    entries.getRange(entries.getLastRow() + 1, 1, 1, SCHEMA.JournalEntries.length).setValues([SCHEMA.JournalEntries.map((c) => safeCell_(entry[c] === undefined ? '' : entry[c]))]);
    const sheet = bankSheet_('JournalLines');
    const values = lines.map((l) => SCHEMA.JournalLines.map((c) => safeCell_(c === 'entryId' ? entry.id : l[c] === undefined ? '' : l[c])));
    sheet.getRange(sheet.getLastRow() + 1, 1, values.length, SCHEMA.JournalLines.length).setValues(values);
    return Object.assign({}, entry, { lines });
  },

  createDraft_(input, actor) {
    if (!LEDGER_JOURNALS[input.journal]) throw ERR.validation('Journal inconnu.');
    const date = cleanDate_(input.date, 'Date');
    if (!date) throw ERR.validation('Indiquez la date.');
    const label = cleanString_(input.label, 'Libellé', 120);
    if (!label) throw ERR.validation('Indiquez le libellé.');
    this.checkLines_(input.lines);
    const entry = {
      id: 'e_' + Utilities.getUuid().replace(/-/g, '').slice(0, 16), journal: input.journal, date, documentRef: input.documentRef || '',
      label, status: 'brouillon', author: actor, createdAt: new Date().toISOString(), period: date.slice(0, 7), number: '', reversalOf: input.reversalOf || ''
    };
    return this.write_(entry, input.lines.map((l) => ({ account: l.account, debitCents: l.debitCents, creditCents: l.creditCents, documentRef: input.documentRef || '' })));
  },

  createFromInput_(data, actor) {
    const lines = (Array.isArray(data.lines) ? data.lines : []).slice(0, 50).map((l, i) => {
      const line = asPlainObject_(l);
      const debit = moneyField_(line.debit, 'Ligne ' + (i + 1) + ', débit');
      const credit = moneyField_(line.credit, 'Ligne ' + (i + 1) + ', crédit');
      return { account: cleanString_(line.account, 'Compte', 8), debitCents: debit === '' ? 0 : debit, creditCents: credit === '' ? 0 : credit };
    });
    return this.createDraft_({ journal: data.journal, date: data.date, label: data.label, lines }, actor);
  },

  /** Brouillon issu d'un document validé, ou d'un rapprochement. Jamais deux fois pour la même pièce. */
  propose_(data, actor) {
    if (data.documentId) {
      const { doc } = DocumentService.find_(data.documentId);
      if (doc.validationStatus !== 'valide') throw ERR.validation('Validez d’abord ce document.');
      if (this.hasEntryFor_(doc.id)) throw ERR.validation('Une écriture existe déjà pour ce document.');
      const gross = Number(doc.grossCents);
      const vat = doc.vatCents === '' ? 0 : Number(doc.vatCents);
      const net = doc.netCents === '' ? gross - vat : Number(doc.netCents);
      if (net + vat !== gross) throw ERR.validation('HT + TVA ne correspond pas au TTC.');
      const label = (doc.supplier + (doc.invoiceNumber ? ' ' + doc.invoiceNumber : '')).slice(0, 120);
      const side = (account, cents, isDebit) => (cents ? [{ account, debitCents: isDebit ? cents : 0, creditCents: isDebit ? 0 : cents }] : []);
      if (doc.type === 'facture_recue' || doc.type === 'recu' || doc.type === 'note_de_frais') {
        const charge = cleanString_(data.chargeAccount, 'Compte de charge', 8) || '6064';
        if (accountType_(charge) !== 'charge' && charge !== '2183') throw ERR.validation('Choisissez un compte de charge (classe 6).');
        return this.createDraft_({ journal: 'AC', date: doc.date, label, documentRef: doc.id, lines: [...side(charge, net, true), ...side('44566', vat, true), ...side('401', gross, false)] }, actor);
      }
      if (doc.type === 'facture_emise') {
        const product = cleanString_(data.productAccount, 'Compte de produit', 8) || '706';
        if (accountType_(product) !== 'produit') throw ERR.validation('Choisissez un compte de produit (classe 7).');
        return this.createDraft_({ journal: 'VE', date: doc.date, label, documentRef: doc.id, lines: [...side('411', gross, true), ...side(product, net, false), ...side('44571', vat, false)] }, actor);
      }
      throw ERR.validation('Ce type de document se comptabilise à la main.');
    }
    const match = MatchService.active_().find((m) => m.id === data.matchId);
    if (!match) throw ERR.validation('Ce rapprochement est introuvable.');
    const ref = 'match:' + match.id;
    if (this.hasEntryFor_(ref)) throw ERR.validation('Une écriture existe déjà pour ce paiement.');
    const { tx } = MatchService.transaction_(match.transactionId);
    const cents = Number(match.amountCents);
    const out = Number(tx.amountCents) < 0;
    const third = out ? '401' : '411';
    return this.createDraft_({
      journal: 'BQ', date: String(tx.operationDate), label: String(tx.rawLabel).slice(0, 120), documentRef: ref,
      lines: [{ account: out ? third : '512', debitCents: cents, creditCents: 0 }, { account: out ? '512' : third, debitCents: 0, creditCents: cents }]
    }, actor);
  },

  /** Opération sans facture (apport, frais bancaires...) : brouillon au journal de banque. */
  fromTransaction_(data, actor) {
    const { tx } = MatchService.transaction_(data.transactionId);
    const ref = 'tx:' + tx.id;
    if (this.hasEntryFor_(ref)) throw ERR.validation('Une écriture existe déjà pour cette opération.');
    if (MatchService.active_().some((m) => m.transactionId === tx.id)) throw ERR.validation('Cette opération est reliée à une facture : comptabilisez le paiement depuis Comptabilité.');
    const account = cleanString_(data.account, 'Compte', 8);
    if (account === '512') throw ERR.validation('Choisissez le compte de contrepartie, pas la banque.');
    const cents = Math.abs(Number(tx.amountCents));
    const out = Number(tx.amountCents) < 0;
    return this.createDraft_({
      journal: 'BQ', date: String(tx.operationDate), label: String(tx.rawLabel).slice(0, 120), documentRef: ref,
      lines: [{ account: out ? account : '512', debitCents: cents, creditCents: 0 }, { account: out ? '512' : account, debitCents: 0, creditCents: cents }]
    }, actor);
  },

  /** Opérations comptabilisées sans justificatif (brouillon ou validée). */
  directRefs_() {
    const refs = {};
    if (!ledgerReady_()) return refs;
    this.rawEntries_().forEach((e) => { if (e.status !== 'abandonne' && String(e.documentRef).indexOf('tx:') === 0) refs[String(e.documentRef).slice(3)] = true; });
    return refs;
  },

  find_(id) {
    const all = this.rawEntries_();
    const index = all.findIndex((e) => e.id === id);
    if (typeof id !== 'string' || index < 0) throw ERR.validation('Cette écriture est introuvable.');
    return { entry: all[index], row: index + 2, all };
  },

  validate_(id, actor) {
    const { entry, row, all } = this.find_(id);
    if (entry.status !== 'brouillon') throw ERR.validation('Seul un brouillon peut être validé.');
    const lines = this.rawLines_().filter((l) => l.entryId === id);
    this.checkLines_(lines);
    const year = String(entry.date).slice(0, 4);
    const prefix = entry.journal + year + '-';
    const count = all.filter((e) => String(e.number).indexOf(prefix) === 0).length;
    const number = prefix + ('000' + (count + 1)).slice(-4);
    setCell_('JournalEntries', row, 'status', 'valide');
    setCell_('JournalEntries', row, 'number', number);
    setCell_('JournalEntries', row, 'validatedBy', actor);
    setCell_('JournalEntries', row, 'validatedAt', new Date().toISOString());
    return Object.assign({}, entry, { status: 'valide', number });
  },

  discard_(id) {
    const { entry, row } = this.find_(id);
    if (entry.status !== 'brouillon') throw ERR.validation('Une écriture validée se corrige par contrepassation.');
    setCell_('JournalEntries', row, 'status', 'abandonne');
    return entry;
  },

  reverse_(id, reason, actor) {
    const { entry, all } = this.find_(id);
    if (entry.status !== 'valide') throw ERR.validation('Seule une écriture validée se contrepasse.');
    if (all.some((e) => e.reversalOf === id && e.status !== 'abandonne')) throw ERR.validation('Cette écriture est déjà contrepassée.');
    const lines = this.rawLines_().filter((l) => l.entryId === id).map((l) => ({ account: l.account, debitCents: l.creditCents, creditCents: l.debitCents }));
    const today = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd');
    const draft = this.createDraft_({ journal: entry.journal, date: today, label: ('Contrepassation ' + entry.number + ' : ' + reason).slice(0, 120), documentRef: 'contrepassation:' + id, reversalOf: id, lines }, actor);
    const done = this.validate_(draft.id, actor);
    return Object.assign(done, { reversalOf: entry.number });
  },

  entries() {
    if (!ledgerReady_()) return { ready: false, entries: [] };
    const lines = this.rawLines_();
    const list = this.rawEntries_().filter((e) => e.status !== 'abandonne').reverse().slice(0, 200);
    const reversed = {};
    list.forEach((e) => { if (e.reversalOf) reversed[e.reversalOf] = true; });
    return {
      entries: list.map((e) => ({
        id: e.id, journal: e.journal, date: String(e.date), label: e.label, status: e.status, number: e.number,
        documentRef: e.documentRef, reversed: Boolean(reversed[e.id]),
        lines: lines.filter((l) => l.entryId === e.id).map((l) => ({ account: l.account, debitCents: l.debitCents, creditCents: l.creditCents }))
      }))
    };
  },

  /** Pièces validées et paiements rapprochés qui n'ont pas encore d'écriture. */
  todo() {
    if (!storageProps_().getProperty(PROP.SPREADSHEET_ID)) return { ready: false, documents: [], payments: [] };
    const used = {};
    this.rawEntries_().forEach((e) => { if (e.status !== 'abandonne') used[e.documentRef] = true; });
    const documents = DocumentService.all_()
      .filter((d) => d.validationStatus === 'valide' && !used[d.id] && ['facture_recue', 'recu', 'note_de_frais', 'facture_emise'].indexOf(d.type) >= 0)
      .map((d) => ({ id: d.id, type: d.type, supplier: d.supplier, date: d.date, grossCents: Number(d.grossCents) }));
    const txs = {};
    BankService.transactions_().forEach((t) => { txs[t.id] = t; });
    const payments = MatchService.active_().filter((m) => !used['match:' + m.id] && txs[m.transactionId]).map((m) => ({
      id: m.id, date: String(txs[m.transactionId].operationDate), label: txs[m.transactionId].rawLabel, amountCents: Number(m.amountCents) * (Number(txs[m.transactionId].amountCents) < 0 ? -1 : 1)
    }));
    return { ready: true, documents, payments };
  },

  /** Écritures validées, contrepassations comprises, dans la période. */
  postedLines_(from, to) {
    const valid = {};
    this.rawEntries_().forEach((e) => {
      const date = String(e.date);
      if (e.status === 'valide' && (!from || date >= from) && (!to || date <= to)) valid[e.id] = e;
    });
    return this.rawLines_().filter((l) => valid[l.entryId]).map((l) => Object.assign(l, { entry: valid[l.entryId] }));
  },

  balance(data) {
    if (!ledgerReady_()) return { rows: [], debitCents: 0, creditCents: 0, balanced: true };
    const from = cleanDate_(data.from, 'Du');
    const to = cleanDate_(data.to, 'Au');
    const labels = {};
    this.accounts().forEach((a) => { labels[a.account] = a.label; });
    const totals = {};
    this.postedLines_(from, to).forEach((l) => {
      const t = totals[l.account] || (totals[l.account] = { account: l.account, label: labels[l.account] || '', debitCents: 0, creditCents: 0 });
      t.debitCents += l.debitCents;
      t.creditCents += l.creditCents;
    });
    const rows = Object.keys(totals).sort().map((k) => Object.assign(totals[k], { balanceCents: totals[k].debitCents - totals[k].creditCents }));
    const debit = rows.reduce((s, r) => s + r.debitCents, 0);
    const credit = rows.reduce((s, r) => s + r.creditCents, 0);
    return { rows, debitCents: debit, creditCents: credit, balanced: debit === credit };
  },

  accountLedger(data) {
    const account = cleanString_(data.account, 'Compte', 8);
    let running = 0;
    const lines = this.postedLines_(cleanDate_(data.from, 'Du'), cleanDate_(data.to, 'Au'))
      .filter((l) => l.account === account)
      .sort((a, b) => (String(a.entry.date) + a.entry.number < String(b.entry.date) + b.entry.number ? -1 : 1))
      .map((l) => {
        running += l.debitCents - l.creditCents;
        return { date: String(l.entry.date), number: l.entry.number, label: l.entry.label, debitCents: l.debitCents, creditCents: l.creditCents, balanceCents: running };
      });
    return { account, lines };
  }
};
