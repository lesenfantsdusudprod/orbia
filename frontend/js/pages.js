import { h, icon, field } from './dom.js';
import { api } from './api.js';
import { readStatement } from './pdf-statement.js';

/*
 * Pages métier. Elles reprennent la maquette, sans aucune donnée inventée :
 * tant qu'un module n'est pas branché, elles affichent des tirets et un état vide.
 */
const euro = (cents, currency = 'EUR') => new Intl.NumberFormat('fr-FR', { style: 'currency', currency }).format(cents / 100);
const dayFr = (iso) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(String(iso).slice(0, 10) + 'T12:00:00Z'));
const monthFr = (key) => new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(key + '-15T12:00:00Z'));
const freshness = (s) => (s.balanceDate ? `Selon le relevé du ${dayFr(s.balanceDate)}` : 'Solde absent du relevé importé');
const SOON = 'Bientôt disponible';
const NONE = '—';

const title = (text, sub, action) => h('header', { class: 'page-title' }, h('div', {}, h('h1', {}, text), sub && h('p', {}, sub)), action);
const soonButton = (label, iconName) => h('button', { class: 'btn', disabled: true, title: SOON }, iconName && icon(iconName), label);
const tabs = (labels) => h('div', { class: 'tabs', 'aria-hidden': 'true' }, labels.map((l, i) => h('span', { class: i === 0 ? 'on' : '' }, l)));
const filters = (search, labels) => h('div', { class: 'filters', 'aria-hidden': 'true' },
  h('div', { class: 'filter filter-search' }, search), labels.map((l) => h('div', { class: 'filter' }, l)));
const empty = (iconName, heading, text) => h('div', { class: 'empty' }, h('span', { class: 'empty-icon' }, icon(iconName)), h('p', { class: 'row-title' }, heading), h('p', {}, text));
const table = (columns) => h('div', { class: 'table-wrap' }, h('table', {},
  h('thead', {}, h('tr', {}, columns.map((c) => h('th', { scope: 'col', class: c.startsWith('=') ? 'num' : '' }, c.replace('=', '')))))));
const mini = (label, iconName, value = NONE) => h('section', { class: 'mini' },
  h('span', { class: 'stat-icon' }, icon(iconName)),
  h('div', {}, h('p', { class: 'stat-note' }, label), h('p', { class: 'mini-value' }, value)));
const stat = (label, iconName, note, value = NONE) => h('section', { class: 'stat' },
  h('div', { class: 'stat-label' }, label, h('span', { class: 'stat-icon' }, icon(iconName))),
  h('p', { class: 'stat-value' }, value),
  h('p', { class: 'stat-note' }, note));

function todo(bank, toVerify = 0) {
  const items = [];
  const links = {};
  if (toVerify) { const t = `${toVerify} document${toVerify > 1 ? 's' : ''} à vérifier`; items.push(t); links[t] = '#/factures'; }
  if (bank.unmatched) items.push(`${bank.unmatched} opération${bank.unmatched > 1 ? 's' : ''} à rapprocher`);
  bank.missingMonths.slice(0, 3).forEach((m) => items.push(`Relevé manquant : ${monthFr(m)}`));
  if (!items.length) return h('p', { class: 'muted' }, 'Rien à traiter pour le moment.');
  return h('div', {}, items.map((t) => h('a', { class: 'more-link', href: links[t] || '#/banque' }, t, icon('chevron'))));
}

export async function homeView(session) {
  // Si le serveur a une version de retard, l'accueil reste utilisable.
  let serverBehind = false;
  const docs = await api('documents.list').catch(() => ({ items: [] }));
  const toVerify = docs.items.filter((d) => d.validationStatus !== 'valide').length;
  const bank = await api('bank.summary').catch((err) => {
    if (err.code !== 'BAD_REQUEST') throw err;
    serverBehind = true;
    return { count: 0, balanceCents: null, balanceDate: '', monthInCents: 0, monthOutCents: 0, unmatched: 0, missingMonths: [] };
  });
  const hasData = bank.count > 0;
  const money = (v) => (hasData ? euro(v) : NONE);
  const balance = bank.balanceCents === null ? NONE : euro(bank.balanceCents);
  const balanceNote = hasData ? freshness(bank) : 'Aucun relevé importé';
  const today = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Europe/Paris' }).format(new Date());
  const needsSetup = !session.company.legalName;
  return [
    title('Bonjour !', `Voici la situation de votre activité au ${today}.`),
    serverBehind && h('div', { class: 'notice', role: 'status' }, h('p', {}, 'Le serveur Orbia doit être mis à jour : les données bancaires ne sont pas disponibles.')),
    needsSetup && h('div', { class: 'notice' },
      h('p', {}, 'Renseignez la société avant de commencer.'),
      session.permissions.includes('company:write')
        ? h('a', { class: 'btn', href: '#/reglages' }, 'Configurer la société')
        : h('p', { class: 'muted' }, 'Un administrateur doit le faire.')),
    h('section', { class: 'hero only-mobile', 'aria-label': 'Trésorerie' },
      h('span', { class: 'hero-icon' }, icon('bank')),
      h('div', {}, h('p', {}, 'Trésorerie'), h('p', { class: 'stat-value' }, balance), h('p', { class: 'stat-note' }, balanceNote))),
    h('div', { class: 'pair only-mobile' }, mini('Encaissements ce mois-ci', 'in', money(bank.monthInCents)), mini('Décaissements ce mois-ci', 'out', money(bank.monthOutCents))),
    h('section', { class: 'card only-mobile' },
      h('h2', {}, 'À traiter'),
      todo(bank, toVerify)),
    h('div', { class: 'stats only-desktop' },
      stat('Trésorerie', 'bank', balanceNote, balance),
      stat('Encaissements', 'in', 'Ce mois-ci', money(bank.monthInCents)),
      stat('Décaissements', 'out', 'Ce mois-ci', money(bank.monthOutCents)),
      stat('TVA à payer', 'vat', 'Aucune période préparée')),
    h('div', { class: 'home-grid only-desktop' },
      h('section', { class: 'card' },
        h('h2', {}, 'Trésorerie'),
        h('div', { class: 'chart-empty' }, h('span', {}, 'La courbe arrivera avec l’historique de vos relevés.'))),
      h('section', { class: 'card' },
        h('h2', {}, 'À traiter'),
        todo(bank, toVerify)))
  ];
}

const BANK_FIELDS = [
  ['date', 'Date de l’opération', true], ['label', 'Libellé', true], ['amount', 'Montant signé'],
  ['debit', 'Débit'], ['credit', 'Crédit'], ['balance', 'Solde'], ['valueDate', 'Date de valeur'],
  ['currency', 'Devise'], ['account', 'Compte'], ['sourceId', 'Identifiant bancaire']
];

async function readCsv(file) {
  const buffer = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(buffer);
  return utf8.includes('\uFFFD') ? new TextDecoder('iso-8859-1').decode(buffer) : utf8;
}

function opRow(t) {
  return h('div', { class: 'op' },
    h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, t.label), h('p', { class: 'stat-note' }, dayFr(t.date))),
    h('div', { class: 'op-end' },
      h('p', { class: t.amountCents >= 0 ? 'amount-in' : 'amount-out' }, euro(t.amountCents, t.currency)),
      h('span', { class: `status ${t.status === 'rapproche' || t.status === 'sans_justificatif' ? 'status-ok' : 'status-warn'}` }, TX_STATUS[t.status] || 'À rapprocher')));
}

const TX_STATUS = { non_rapproche: 'À rapprocher', partiel: 'Partiel', rapproche: 'Rapprochée', sans_justificatif: 'Sans justificatif' };
const amountText = (cents) => (cents / 100).toFixed(2).replace('.', ',');

/** Opération dépliable : rapprochements existants et suggestions. */
function txItem(t, canMatch, canBook) {
  const panel = h('div', { class: 'match-panel', hidden: true });
  const reload = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  async function open() {
    if (!panel.hidden) { panel.hidden = true; return; }
    panel.hidden = false;
    panel.replaceChildren(h('p', { class: 'muted' }, 'Chargement'));
    const msg = h('p', { role: 'status' });
    const say = (text, ok) => { msg.className = ok ? 'form-ok' : 'form-error'; msg.textContent = text; };
    try {
      const r = await api('match.suggest', { transactionId: t.id });
      const linked = r.linked.map((m) => {
        const reason = h('input', { class: 'filter', placeholder: 'Motif', 'aria-label': 'Motif de l’annulation', maxlength: 200 });
        const cancel = h('button', { class: 'btn btn-ghost', onclick: async () => {
          try { await api('match.cancel', { id: m.id, reason: reason.value }); reload(); } catch (err) { say(err.message, false); }
        } }, 'Annuler');
        return h('div', { class: 'row' },
          h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, m.supplier), h('p', { class: 'stat-note' }, `Relié pour ${euro(m.amountCents)}`)),
          canMatch && h('div', { class: 'row-controls' }, reason, cancel));
      });
      const suggestions = r.suggestions.map((d) => {
        const amount = h('input', { class: 'filter', value: amountText(Math.min(d.remainingCents, r.remainingCents)), inputmode: 'decimal', 'aria-label': `Montant pour ${d.supplier}` });
        const link = h('button', { class: 'btn', onclick: async () => {
          link.disabled = true;
          try { await api('match.confirm', { transactionId: t.id, documentId: d.documentId, amount: amount.value, score: d.score }); reload(); } catch (err) { say(err.message, false); link.disabled = false; }
        } }, 'Relier');
        return h('div', { class: 'row' },
          h('div', { class: 'row-main' },
            h('p', { class: 'row-title' }, `${d.supplier}${d.invoiceNumber ? `, ${d.invoiceNumber}` : ''}`),
            h('p', { class: 'stat-note' }, `${d.date ? dayFr(d.date) : 'Sans date'}, reste ${euro(d.remainingCents)} sur ${euro(d.grossCents)}`),
            h('span', { class: `status ${d.score >= 70 ? 'status-ok' : 'status-warn'}` }, `Confiance ${d.score} %`)),
          canMatch && h('div', { class: 'row-controls' }, amount, link));
      });
      let direct = null;
      if (canBook && t.status === 'sans_justificatif') {
        direct = h('p', { class: 'muted' }, 'Comptabilisée sans justificatif. Retrouvez l’écriture dans Comptabilité.');
      } else if (canBook && linked.length === 0) {
        const { accounts } = await api('ledger.accounts');
        const COMMON = ['455', '627', '101', '164', '580', '471'];
        const sorted = [...accounts.filter((a) => a.active && COMMON.includes(a.account)), ...accounts.filter((a) => a.active && !COMMON.includes(a.account) && a.account !== '512')];
        const select = h('select', { class: 'filter', 'aria-label': 'Compte de contrepartie' }, sorted.map((a) => h('option', { value: a.account }, `${a.account} ${a.label}`)));
        const go = h('button', { class: 'btn btn-ghost', onclick: async () => {
          go.disabled = true;
          try { await api('ledger.fromTransaction', { transactionId: t.id, account: select.value }); reload(); } catch (err) { say(err.message, false); go.disabled = false; }
        } }, 'Comptabiliser sans justificatif');
        direct = h('div', { class: 'direct' },
          h('p', { class: 'stat-note' }, 'Pas de facture ? Apport, remboursement d’associé, frais bancaires… choisissez le compte :'),
          h('div', { class: 'row-controls' }, select, go));
      }
      panel.replaceChildren(
        direct,
        linked.length > 0 && h('div', {}, h('p', { class: 'stat-note' }, 'Documents reliés'), ...linked),
        t.status !== 'sans_justificatif' && r.remainingCents > 0 && h('p', { class: 'stat-note' }, `Reste à rapprocher : ${euro(r.remainingCents)}`),
        t.status !== 'sans_justificatif' && r.remainingCents > 0 && (suggestions.length ? h('div', {}, ...suggestions) : h('p', { class: 'muted' }, 'Aucun document validé ne correspond. Ajoutez et validez la facture dans Factures.')),
        msg);
      panel.replaceChildren(...[...panel.childNodes].filter(Boolean));
    } catch (err) { panel.replaceChildren(h('p', { class: 'form-error' }, err.message)); }
  }
  return h('div', { class: 'tx' }, h('button', { class: 'tx-toggle', type: 'button', onclick: open, 'aria-label': `Rapprocher ${t.label}` }, opRow(t)), panel);
}

async function bankView(session) {
  const canImport = session.permissions.includes('bank:import');
  const [summary, list] = await Promise.all([api('bank.summary'), api('bank.list', { limit: 50 })]);
  const wizard = h('div', { class: 'form' });
  const message = h('p', { role: 'status' });
  const say = (text, ok) => { message.className = ok ? 'form-ok' : 'form-error'; message.textContent = text; };
  const reload = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  let file = { name: '', content: '' };

  function showReport(preview, mapping) {
    const r = preview.report;
    const blocked = r.errorCount > 0 || r.newCount === 0;
    const go = h('button', { class: 'btn', disabled: blocked, onclick: async () => {
      go.disabled = true;
      say('Import en cours', true);
      try {
        const done = await api('bank.import', { fileName: file.name, content: file.content, mapping });
        wizard.replaceChildren();
        say(`${done.added} opération(s) importée(s).`, true);
        setTimeout(reload, 900);
      } catch (err) { say(err.message, false); go.disabled = false; }
    } }, `Importer ${r.newCount} opération(s)`);
    wizard.replaceChildren(h('section', { class: 'card' },
      h('h2', {}, 'Vérifiez avant d’importer'),
      h('div', {},
        h('div', { class: 'row' }, h('p', { class: 'row-main' }, 'Lignes lues'), h('span', {}, String(r.total))),
        h('div', { class: 'row' }, h('p', { class: 'row-main' }, 'Nouvelles opérations'), h('span', {}, String(r.newCount))),
        h('div', { class: 'row' }, h('p', { class: 'row-main' }, 'Déjà présentes'), h('span', {}, String(r.valid - r.newCount))),
        h('div', { class: 'row' }, h('p', { class: 'row-main' }, 'Lignes en erreur'), h('span', { class: r.errorCount ? 'status status-error' : '' }, String(r.errorCount))),
        r.firstDate && h('div', { class: 'row' }, h('p', { class: 'row-main' }, 'Période'), h('span', {}, `${dayFr(r.firstDate)} au ${dayFr(r.lastDate)}`))),
      file.statement && h('div', { class: 'notice' },
        h('p', {}, `Lu dans le PDF : ${file.statement.count} opération(s), ${euro(file.statement.inCents)} d’entrées et ${euro(file.statement.outCents)} de sorties.`),
        file.statement.checked
          ? h('p', {}, 'Ces totaux correspondent à ceux imprimés sur le relevé.')
          : h('p', {}, h('strong', {}, 'Comparez ces totaux à ceux de votre relevé avant d’importer.'), ' Un PDF peut être mal lu.')),
      r.errors.length > 0 && h('ul', { class: 'errors' }, r.errors.map((e) => h('li', {}, e))),
      r.errorCount > 0 && h('p', { class: 'form-error' }, 'Corrigez le fichier ou les colonnes : rien ne sera importé tant qu’il reste une erreur.'),
      r.errorCount === 0 && r.newCount === 0 && h('p', { class: 'muted' }, 'Toutes ces opérations sont déjà dans Orbia.'),
      h('div', {}, r.preview.map((t) => opRow({ ...t, status: 'non_rapproche' }))),
      h('div', { class: 'form-foot' }, go, h('button', { class: 'btn btn-ghost', onclick: () => showMapping(preview) }, 'Modifier les colonnes'), h('button', { class: 'btn btn-ghost', onclick: () => wizard.replaceChildren() }, 'Annuler'))));
  }

  function showMapping(preview) {
    const selects = {};
    const check = h('button', { class: 'btn', type: 'submit' }, 'Vérifier le fichier');
    const fields = BANK_FIELDS.map(([key, label, required]) => {
      selects[key] = h('select', { name: key }, h('option', { value: '' }, required ? 'Choisir une colonne' : 'Aucune'),
        preview.headers.map((c) => h('option', { value: c, selected: preview.suggested[c] === undefined && preview.suggested[key] === c }, c)));
      return field(label, selects[key]);
    });
    wizard.replaceChildren(h('form', { class: 'card form', novalidate: true, onsubmit: async (event) => {
      event.preventDefault();
      const mapping = Object.fromEntries(Object.entries(selects).map(([k, el]) => [k, el.value]).filter(([, v]) => v));
      check.disabled = true;
      say('Vérification en cours', true);
      try {
        const result = await api('bank.preview', { content: file.content, mapping });
        say('', true);
        showReport(result, mapping);
      } catch (err) { say(err.message, false); check.disabled = false; }
    } },
      h('h2', {}, 'Confirmez les colonnes'),
      h('p', { class: 'muted' }, `${file.name} : ${preview.rowCount} ligne(s). Indiquez un montant signé, ou bien les colonnes débit et crédit.`),
      preview.alreadyImported && h('p', { class: 'form-error' }, 'Ce fichier a déjà été importé : il n’ajoutera rien.'),
      h('div', { class: 'form-grid' }, fields),
      h('div', { class: 'form-foot' }, check, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => wizard.replaceChildren() }, 'Annuler'))));
  }

  const input = h('input', { type: 'file', accept: '.csv,.pdf,application/pdf,text/csv,text/comma-separated-values,application/csv,application/vnd.ms-excel,text/plain', class: 'sr-only', 'aria-label': 'Choisir un fichier CSV', onchange: async () => {
    const chosen = input.files[0];
    input.value = '';
    if (!chosen) return;
    if (chosen.size > 4000000) { say('Ce fichier dépasse 4 Mo. Importez une période plus courte.', false); return; }
    say('Lecture du fichier', true);
    try {
      const isPdf = /\.pdf$/i.test(chosen.name) || chosen.type === 'application/pdf';
      const statement = isPdf ? await readStatement(chosen) : null;
      file = { name: chosen.name, content: statement ? statement.csv : await readCsv(chosen), statement };
      const preview = await api('bank.preview', { content: file.content });
      say('', true);
      showMapping(preview);
    } catch (err) { say(err.message, false); }
  } });
  const scan = h('button', { class: 'btn btn-ghost', onclick: async () => {
    scan.disabled = true;
    say('Lecture du dossier Drive', true);
    try {
      const r = await api('bank.scanFolder');
      say(`${r.imported} fichier(s) importé(s), ${r.added} opération(s) ajoutée(s).${r.waiting.length ? ` En attente : ${r.waiting.join(', ')}.` : ''}`, r.waiting.length === 0);
      if (r.imported) setTimeout(reload, 900);
    } catch (err) { say(err.message, false); }
    scan.disabled = false;
  } }, 'Vérifier le dossier Drive');

  const importCard = h('section', { class: 'card' },
    h('div', { class: 'import' },
      h('span', { class: 'stat-icon' }, icon('bank')),
      h('div', {}, h('p', { class: 'row-title' }, 'Importer un relevé bancaire'), h('p', { class: 'muted' }, 'Fichier CSV ou PDF de Qonto'))),
    !list.ready
      ? h('p', { class: 'muted' }, canImport ? 'Créez d’abord l’espace Orbia dans Réglages, Stockage.' : 'Un administrateur doit d’abord créer l’espace Orbia.')
      : canImport
        ? h('div', { class: 'form-foot' }, h('button', { class: 'btn', onclick: () => input.click() }, icon('upload'), 'Importer depuis Qonto'), scan, input)
        : h('p', { class: 'muted' }, 'Seul un administrateur peut importer un relevé.'),
    message);

  return [
    title('Banque & rapprochement', 'Importez vos relevés et retrouvez vos opérations.'),
    importCard,
    wizard,
    summary.missingMonths.length > 0 && h('div', { class: 'notice', role: 'status' },
      h('p', {}, `Aucune opération pour : ${summary.missingMonths.map(monthFr).join(', ')}. Vérifiez qu’aucun relevé ne manque.`)),
    h('section', { class: 'card' },
      h('p', { class: 'stat-note' }, 'Solde du compte'),
      h('p', { class: 'stat-value' }, summary.balanceCents === null ? NONE : euro(summary.balanceCents)),
      summary.count > 0 && h('p', { class: 'stat-note' }, freshness(summary))),
    h('section', { class: 'card' },
      h('h2', {}, list.total > list.items.length ? `Dernières opérations (${list.items.length} sur ${list.total})` : 'Dernières opérations'),
      list.items.length
        ? h('div', {}, list.items.map((t) => txItem(t, session.permissions.includes('bank:match'), session.permissions.includes('ledger:write'))))
        : empty('bank', 'Aucune opération', 'Vos opérations apparaîtront ici après le premier import.')),
    list.imports.length > 0 && h('section', { class: 'card' },
      h('h2', {}, 'Historique des imports'),
      h('div', {}, list.imports.map((i) => h('div', { class: 'row' },
        h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, i.fileName), h('p', { class: 'stat-note' }, `${dayFr(i.importedAt)}, ${i.importedBy}`)),
        h('span', {}, `${i.rowCount} ligne(s)`)))))
  ];
}

const DOC_TYPES = [['facture_recue', 'Facture reçue'], ['facture_emise', 'Facture émise'], ['recu', 'Reçu'], ['avoir', 'Avoir'], ['contrat', 'Contrat'], ['decompte', 'Décompte de billetterie'], ['note_de_frais', 'Justificatif de note de frais']];
const docTypeLabel = (t) => (DOC_TYPES.find(([k]) => k === t) || [t, t])[1];
const centsText = (v) => (v === '' || v === null || v === undefined ? '' : (v / 100).toFixed(2).replace('.', ','));

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error(`Lecture impossible : ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function docRow(d) {
  return h('a', { class: 'op doc-link', href: `#/factures/${d.id}` },
    h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, d.supplier || d.fileName), h('p', { class: 'stat-note' }, `${docTypeLabel(d.type)}${d.date ? `, ${dayFr(d.date)}` : ''}`)),
    h('div', { class: 'op-end' },
      h('p', { class: 'row-title' }, d.grossCents === '' ? NONE : euro(d.grossCents)),
      h('span', { class: `status ${d.validationStatus === 'valide' ? 'status-ok' : 'status-warn'}` }, d.validationStatus === 'valide' ? 'Validé' : 'À vérifier')));
}

async function invoicesView(session) {
  const canWrite = session.permissions.includes('documents:write');
  const data = await api('documents.list').catch((err) => {
    if (err.code !== 'BAD_REQUEST') throw err;
    return null;
  });
  if (!data) {
    return [
      title('Factures & documents', 'Centralisez vos factures, justificatifs et documents comptables.'),
      h('div', { class: 'notice', role: 'status' }, h('p', {}, 'Le serveur Orbia doit être mis à jour pour activer les factures.'))
    ];
  }
  const message = h('p', { role: 'status' });
  const say = (text, ok) => { message.className = ok ? 'form-ok' : 'form-error'; message.textContent = text; };
  const reload = () => window.dispatchEvent(new HashChangeEvent('hashchange'));

  async function send(files) {
    let added = 0;
    const problems = [];
    for (const [i, file] of [...files].entries()) {
      say(`Envoi ${i + 1} sur ${files.length} : ${file.name}`, true);
      try {
        if (file.size > 10000000) throw new Error('fichier de plus de 10 Mo');
        const r = await api('documents.upload', { fileName: file.name, mimeType: file.type, base64: await toBase64(file) });
        if (r.duplicate) problems.push(`${file.name} : déjà dans Orbia`); else added++;
      } catch (err) { problems.push(`${file.name} : ${err.message}`); }
    }
    if (problems.length) say(`${added} ajouté(s). ${problems.join('. ')}.`, false);
    else { say(`${added} document(s) ajouté(s).`, true); setTimeout(reload, 700); }
  }

  const pick = (attrs) => h('input', { type: 'file', class: 'sr-only', 'aria-hidden': 'true', tabindex: '-1', onchange: (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) send(f); }, ...attrs });
  const camera = pick({ accept: 'image/*', capture: 'environment' });
  const upload = pick({ accept: '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png', multiple: true });
  const pending = data.items.filter((d) => d.validationStatus !== 'valide');
  const done = data.items.filter((d) => d.validationStatus === 'valide');

  return [
    title('Factures & documents', 'Centralisez vos factures, justificatifs et documents comptables.'),
    !data.ready
      ? h('div', { class: 'notice' }, h('p', {}, 'Créez d’abord l’espace Orbia dans Réglages, Stockage.'))
      : canWrite && h('section', { class: 'drop', ondragover: (e) => e.preventDefault(), ondrop: (e) => { e.preventDefault(); send([...e.dataTransfer.files]); } },
        h('div', { class: 'actions' },
          h('button', { class: 'btn', onclick: () => camera.click() }, icon('camera'), 'Photographier'),
          h('button', { class: 'btn btn-ghost', onclick: () => upload.click() }, icon('upload'), 'Télécharger')),
        h('p', { class: 'only-desktop' }, 'Ou glissez vos fichiers ici. PDF, JPG ou PNG, 10 Mo maximum.'),
        camera, upload, message),
    h('section', { class: 'card' },
      h('h2', {}, `À vérifier (${pending.length})`),
      pending.length ? h('div', {}, pending.map(docRow)) : empty('docs', 'Rien à vérifier', 'Vos nouveaux documents apparaîtront ici.')),
    done.length > 0 && h('section', { class: 'card' }, h('h2', {}, `Validés (${done.length})`), h('div', {}, done.map(docRow)))
  ];
}

async function invoiceDetailView(session, id) {
  const { document: d, issues } = await api('documents.list', { id });
  const locked = d.validationStatus === 'valide';
  const canWrite = session.permissions.includes('documents:write') && !locked;
  const canValidate = session.permissions.includes('documents:validate');
  const message = h('p', { role: 'status' });
  const say = (text, ok) => { message.className = ok ? 'form-ok' : 'form-error'; message.textContent = text; };
  const reload = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  const input = (name, label, value, attrs = {}) => field(label, h('input', { name, value, readOnly: !canWrite, autocomplete: 'off', ...attrs }));
  const preview = h('div', { class: 'doc-preview' }, h('p', { class: 'muted' }, 'Chargement du document'));

  api('documents.file', { id }).then((f) => {
    const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: f.mimeType }));
    preview.replaceChildren(f.mimeType.startsWith('image/')
      ? h('img', { src: url, alt: `Aperçu de ${d.fileName}` })
      : h('a', { class: 'btn btn-ghost', href: url, target: '_blank', rel: 'noopener' }, 'Ouvrir le PDF'));
  }).catch((err) => preview.replaceChildren(h('p', { class: 'form-error' }, err.message)));

  async function save(form) {
    const v = Object.fromEntries(new FormData(form));
    return api('documents.update', { id, ...v });
  }
  const run = (button, work, done) => async () => {
    button.disabled = true;
    say('', true);
    try { await work(); say(done, true); setTimeout(reload, 600); } catch (err) { say(err.message, false); button.disabled = false; }
  };

  const form = h('form', { class: 'card form', novalidate: true, onsubmit: (e) => e.preventDefault() },
    h('h2', {}, 'Informations'),
    field('Type', h('select', { name: 'type', disabled: !canWrite }, DOC_TYPES.map(([k, l]) => h('option', { value: k, selected: k === d.type }, l)))),
    h('div', { class: 'form-grid' },
      input('supplier', 'Fournisseur ou client', d.supplier, { maxlength: 160 }),
      input('date', 'Date', d.date, { type: 'date' }),
      input('invoiceNumber', 'Numéro', d.invoiceNumber, { maxlength: 60 })),
    h('div', { class: 'form-grid' },
      input('net', 'Montant HT', centsText(d.netCents), { inputmode: 'decimal' }),
      input('vat', 'TVA', centsText(d.vatCents), { inputmode: 'decimal' }),
      input('gross', 'Montant TTC', centsText(d.grossCents), { inputmode: 'decimal' })),
    issues.length > 0 && h('ul', { class: 'errors' }, issues.map((i) => h('li', {}, i))));
  const aiBtn = h('button', { class: 'btn btn-ghost', type: 'button' }, 'Lire avec l’IA');
  aiBtn.addEventListener('click', async () => {
    aiBtn.disabled = true;
    say('Lecture en cours', true);
    try {
      const { suggestion: g } = await api('documents.extract', { id });
      const put = (name, value) => { if (value) form.elements[name].value = value; };
      put('type', g.type); put('supplier', g.supplier); put('date', g.date); put('invoiceNumber', g.invoiceNumber);
      put('net', g.net); put('vat', g.vat); put('gross', g.gross);
      say(g.uncertain.length ? `Vérifiez tout, surtout : ${g.uncertain.join(', ')}. Rien n’est enregistré pour l’instant.` : 'Vérifiez les valeurs proposées. Rien n’est enregistré pour l’instant.', true);
    } catch (err) { say(err.message, false); }
    aiBtn.disabled = false;
  });
  const saveBtn = h('button', { class: 'btn btn-ghost', type: 'button' }, 'Enregistrer');
  saveBtn.addEventListener('click', run(saveBtn, () => save(form), 'Document enregistré.'));
  const validateBtn = h('button', { class: 'btn', type: 'button' }, 'Valider le document');
  validateBtn.addEventListener('click', run(validateBtn, async () => { await save(form); await api('documents.validate', { id }); }, 'Document validé.'));
  const reason = h('input', { 'aria-label': 'Motif de la réouverture', placeholder: 'Motif de la réouverture', maxlength: 200 });
  const reopenBtn = h('button', { class: 'btn btn-ghost', type: 'button' }, 'Rouvrir le document');
  reopenBtn.addEventListener('click', run(reopenBtn, () => api('documents.reopen', { id, reason: reason.value }), 'Document rouvert.'));
  form.append(h('div', { class: 'form-foot' },
    canWrite && aiBtn, canWrite && saveBtn, canWrite && canValidate && validateBtn,
    locked && canValidate && reason, locked && canValidate && reopenBtn), message);

  return [
    title(d.supplier || d.fileName, docTypeLabel(d.type), h('a', { class: 'btn btn-ghost', href: '#/factures' }, 'Retour à la liste')),
    h('div', { class: 'tva-grid' }, form, h('section', { class: 'card' }, h('h2', {}, 'Document'), preview))
  ];
}

export const documentDetail = invoiceDetailView;

function eventsView() {
  return [
    title('Événements', 'Suivez la rentabilité de vos projets.', soonButton('Nouvel événement', 'plus')),
    h('section', { class: 'card' },
      tabs(['Vue globale', 'Par événement']),
      empty('calendar', 'Aucun événement', 'Créez un événement pour suivre son budget, ses recettes et ses dépenses.'))
  ];
}

function vatView() {
  const rows = ['Opérations au taux normal', 'Opérations au taux réduit', 'Opérations exonérées'];
  return [
    h('header', { class: 'page-title' }, h('div', {},
      h('h1', {}, h('span', { class: 'only-desktop' }, 'TVA mensuelle'), h('span', { class: 'only-mobile' }, 'Déclaration de TVA')),
      h('p', {}, 'Préparez et suivez vos déclarations de TVA (CA3).'))),
    h('div', { class: 'pair only-mobile' }, mini('TVA collectée', 'in'), mini('TVA déductible', 'out')),
    h('ol', { class: 'steps', 'aria-label': 'Étapes de la déclaration' },
      ['Données', 'Contrôles', 'Validation'].map((s, i) => h('li', { class: i === 0 ? 'on' : '' }, h('b', {}, String(i + 1)), s))),
    h('div', { class: 'tva-grid' },
      h('section', { class: 'card' },
        h('h2', {}, 'Détail de la déclaration (CA3)'),
        h('div', { class: 'table-wrap' }, h('table', {},
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Opération'), h('th', { scope: 'col', class: 'num' }, 'Base imposable'), h('th', { scope: 'col', class: 'num' }, 'TVA'))),
          h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, r), h('td', { class: 'num' }, NONE), h('td', { class: 'num' }, NONE)))))),
        h('div', { class: 'tva-total' }, h('span', {}, 'TVA à payer'), h('span', {}, NONE)),
        h('div', { class: 'only-mobile' }, h('button', { class: 'btn btn-wide', disabled: true, title: SOON }, 'Préparer la déclaration'))),
      h('section', { class: 'card' },
        h('h2', {}, 'Contrôles et alertes'),
        empty('vat', 'Aucun contrôle lancé', 'Les contrôles porteront sur vos pièces une fois la période préparée.')))
  ];
}

function tripsView() {
  return [
    title('Déplacements & notes de frais', 'Suivez vos déplacements et générez vos notes de frais.', soonButton('Ajouter un déplacement', 'plus')),
    h('section', { class: 'card' },
      tabs(['Tous', 'À valider', 'Remboursés']),
      filters('Rechercher un déplacement', ['Période', 'Événement', 'Statut']),
      table(['Date', 'Trajet', 'Événement', '=Distance', '=Montant', 'Statut']),
      empty('car', 'Aucun déplacement', 'Vos trajets et notes de frais apparaîtront ici.'))
  ];
}

const JOURNALS = [['BQ', 'Banque'], ['AC', 'Achats'], ['VE', 'Ventes'], ['OD', 'Opérations diverses']];
const ledgerTabs = (active) => h('nav', { class: 'subnav', 'aria-label': 'Comptabilité' },
  [['#/comptabilite', 'Écritures'], ['#/comptabilite/balance', 'Balance'], ['#/comptabilite/grand-livre', 'Grand livre'], ['#/comptabilite/plan', 'Plan comptable']]
    .map(([href, label]) => h('a', { href, 'aria-current': href === active ? 'page' : null }, label)));
const ledgerHead = (active) => [
  title('Comptabilité', 'Écritures en partie double, balance et grand livre.'),
  h('div', { class: 'notice' }, h('p', {}, 'Comptabilité préparatoire : faites-la vérifier avant tout usage officiel.')),
  ledgerTabs(active)
];
const accountOptions = (accounts, filter, selected) => accounts.filter(filter).map((a) => h('option', { value: a.account, selected: a.account === selected }, `${a.account} ${a.label}`));
const centsCell = (c) => h('td', { class: 'num' }, c ? amountText(c) : '');

function entryCard(e, perms, say) {
  const reload = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  const act = (action, payload) => async (ev) => {
    ev.currentTarget.disabled = true;
    try { await api(action, payload()); reload(); } catch (err) { say(err.message, false); ev.currentTarget.disabled = false; }
  };
  const reason = h('input', { class: 'filter', placeholder: 'Motif', 'aria-label': 'Motif de la contrepassation', maxlength: 200 });
  const isDraft = e.status === 'brouillon';
  return h('article', { class: 'entry' },
    h('div', { class: 'row' },
      h('div', { class: 'row-main' },
        h('p', { class: 'row-title' }, e.label),
        h('p', { class: 'stat-note' }, `${isDraft ? 'Brouillon' : e.number}, ${dayFr(e.date)}, journal ${e.journal}`)),
      h('span', { class: `status ${isDraft ? 'status-warn' : e.reversed ? '' : 'status-ok'}` }, isDraft ? 'À valider' : e.reversed ? 'Contrepassée' : 'Validée')),
    h('div', { class: 'table-wrap' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Compte'), h('th', { scope: 'col', class: 'num' }, 'Débit'), h('th', { scope: 'col', class: 'num' }, 'Crédit'))),
      h('tbody', {}, e.lines.map((l) => h('tr', {}, h('td', {}, l.account), centsCell(l.debitCents), centsCell(l.creditCents)))))),
    h('div', { class: 'form-foot' },
      isDraft && perms.includes('ledger:validate') && h('button', { class: 'btn', onclick: act('ledger.validate', () => ({ id: e.id })) }, 'Valider l’écriture'),
      isDraft && perms.includes('ledger:write') && h('button', { class: 'btn btn-ghost', onclick: act('ledger.discard', () => ({ id: e.id })) }, 'Abandonner'),
      !isDraft && !e.reversed && !String(e.documentRef).startsWith('contrepassation:') && perms.includes('ledger:validate') && [reason, h('button', { class: 'btn btn-ghost', onclick: act('ledger.reverse', () => ({ id: e.id, reason: reason.value })) }, 'Contrepasser')]));
}

function newEntryForm(accounts, say) {
  const linesBox = h('div', { class: 'lines' });
  const total = h('p', { class: 'stat-note', role: 'status' });
  const cents = (v) => Math.round(Number(String(v).replace(/\s/g, '').replace(',', '.')) * 100) || 0;
  const refresh = () => {
    let d = 0; let c = 0;
    linesBox.querySelectorAll('.line').forEach((l) => { d += cents(l.querySelector('[name=debit]').value); c += cents(l.querySelector('[name=credit]').value); });
    total.textContent = `Débit ${euro(d)}, crédit ${euro(c)}${d === c ? '' : `, écart ${euro(d - c)}`}`;
    total.className = d === c && d > 0 ? 'form-ok' : 'stat-note';
  };
  const addLine = () => linesBox.append(h('div', { class: 'line' },
    h('select', { name: 'account', 'aria-label': 'Compte' }, h('option', { value: '' }, 'Compte'), accountOptions(accounts, (a) => a.active)),
    h('input', { name: 'debit', placeholder: 'Débit', inputmode: 'decimal', 'aria-label': 'Débit', oninput: refresh }),
    h('input', { name: 'credit', placeholder: 'Crédit', inputmode: 'decimal', 'aria-label': 'Crédit', oninput: refresh })));
  addLine(); addLine(); refresh();
  const form = h('form', { class: 'card form', novalidate: true, onsubmit: async (ev) => {
    ev.preventDefault();
    const lines = [...linesBox.querySelectorAll('.line')].map((l) => ({ account: l.querySelector('[name=account]').value, debit: l.querySelector('[name=debit]').value, credit: l.querySelector('[name=credit]').value })).filter((l) => l.account || l.debit || l.credit);
    try {
      await api('ledger.createDraft', { journal: form.elements.journal.value, date: form.elements.date.value, label: form.elements.label.value, lines });
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (err) { say(err.message, false); }
  } },
    h('h2', {}, 'Nouvelle écriture'),
    h('div', { class: 'form-grid' },
      field('Journal', h('select', { name: 'journal' }, JOURNALS.map(([k, l]) => h('option', { value: k, selected: k === 'OD' }, l)))),
      field('Date', h('input', { name: 'date', type: 'date' })),
      field('Libellé', h('input', { name: 'label', maxlength: 120 }))),
    linesBox, total,
    h('div', { class: 'form-foot' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => addLine() }, icon('plus'), 'Ajouter une ligne'), h('button', { class: 'btn', type: 'submit' }, 'Créer le brouillon')));
  return form;
}

async function ledgerView(session) {
  const perms = session.permissions;
  const [{ accounts }, { entries, ready }, todo] = await Promise.all([api('ledger.accounts'), api('ledger.entries'), api('ledger.todo')]);
  if (ready === false) return [...ledgerHead('#/comptabilite'), h('div', { class: 'notice' }, h('p', {}, 'Créez d’abord l’espace Orbia dans Réglages, Stockage.'))];
  const message = h('p', { role: 'status' });
  const say = (text, ok) => { message.className = ok ? 'form-ok' : 'form-error'; message.textContent = text; };
  const propose = (payload) => async (ev) => {
    ev.currentTarget.disabled = true;
    try { await api('ledger.propose', payload()); window.dispatchEvent(new HashChangeEvent('hashchange')); } catch (err) { say(err.message, false); ev.currentTarget.disabled = false; }
  };
  const docRows = todo.documents.map((d) => {
    const sale = d.type === 'facture_emise';
    const select = h('select', { class: 'filter', 'aria-label': sale ? 'Compte de produit' : 'Compte de charge' },
      accountOptions(accounts, (a) => a.active && a.account.startsWith(sale ? '7' : '6'), sale ? '706' : '6064'));
    return h('div', { class: 'row' },
      h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, d.supplier || 'Document'), h('p', { class: 'stat-note' }, `${sale ? 'Vente' : 'Achat'}, ${d.date ? dayFr(d.date) : ''}, ${euro(d.grossCents)}`)),
      perms.includes('ledger:write') && h('div', { class: 'row-controls' }, select,
        h('button', { class: 'btn btn-ghost', onclick: propose(() => (sale ? { documentId: d.id, productAccount: select.value } : { documentId: d.id, chargeAccount: select.value })) }, 'Préparer l’écriture')));
  });
  const payRows = todo.payments.map((p) => h('div', { class: 'row' },
    h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, p.label), h('p', { class: 'stat-note' }, `Paiement, ${dayFr(p.date)}, ${euro(p.amountCents)}`)),
    perms.includes('ledger:write') && h('div', { class: 'row-controls' }, h('button', { class: 'btn btn-ghost', onclick: propose(() => ({ matchId: p.id })) }, 'Préparer l’écriture'))));
  const drafts = entries.filter((e) => e.status === 'brouillon');
  const posted = entries.filter((e) => e.status === 'valide');
  return [
    ...ledgerHead('#/comptabilite'),
    message,
    (docRows.length + payRows.length) > 0 && h('section', { class: 'card' }, h('h2', {}, `À comptabiliser (${docRows.length + payRows.length})`), h('div', {}, docRows, payRows)),
    drafts.length > 0 && h('section', { class: 'card' }, h('h2', {}, `Brouillons (${drafts.length})`), h('div', {}, drafts.map((e) => entryCard(e, perms, say)))),
    perms.includes('ledger:write') && newEntryForm(accounts, say),
    h('section', { class: 'card' }, h('h2', {}, 'Écritures validées'),
      posted.length ? h('div', {}, posted.map((e) => entryCard(e, perms, say))) : empty('ledger', 'Aucune écriture validée', 'Préparez une écriture depuis une facture validée, ou créez-la à la main.'))
  ];
}

function periodForm(onChange) {
  const from = h('input', { type: 'date', 'aria-label': 'Du' });
  const to = h('input', { type: 'date', 'aria-label': 'Au' });
  return h('div', { class: 'filters' }, field('Du', from), field('Au', to), h('button', { class: 'btn btn-ghost', onclick: () => onChange(from.value, to.value) }, 'Afficher'));
}

async function balanceView() {
  const slot = h('div', {});
  async function show(from, to) {
    try {
      const r = await api('ledger.balance', { from, to });
      slot.replaceChildren(
        h('p', {}, h('span', { class: `status ${r.balanced ? 'status-ok' : 'status-error'}` }, r.balanced ? 'Débit = crédit' : 'Déséquilibre : à corriger')),
        r.rows.length ? h('div', { class: 'table-wrap' }, h('table', {},
          h('thead', {}, h('tr', {}, ['Compte', 'Intitulé', '=Débit', '=Crédit', '=Solde'].map((c) => h('th', { scope: 'col', class: c.startsWith('=') ? 'num' : '' }, c.replace('=', ''))))),
          h('tbody', {}, r.rows.map((row) => h('tr', {}, h('td', {}, row.account), h('td', {}, row.label), centsCell(row.debitCents), centsCell(row.creditCents), h('td', { class: 'num' }, amountText(row.balanceCents))))),
          h('tfoot', {}, h('tr', {}, h('th', { colspan: '2' }, 'Total'), centsCell(r.debitCents), centsCell(r.creditCents), h('td', {}))))) : empty('ledger', 'Aucune écriture validée', 'La balance se remplit avec les écritures validées.'));
    } catch (err) { slot.replaceChildren(h('p', { class: 'form-error' }, err.message)); }
  }
  await show('', '');
  return [...ledgerHead('#/comptabilite/balance'), h('section', { class: 'card' }, h('h2', {}, 'Balance'), periodForm(show), slot)];
}

async function accountLedgerView() {
  const { accounts } = await api('ledger.accounts');
  const select = h('select', { class: 'filter', 'aria-label': 'Compte' }, accountOptions(accounts, () => true, '512'));
  const slot = h('div', {});
  async function show() {
    try {
      const r = await api('ledger.account', { account: select.value });
      slot.replaceChildren(r.lines.length ? h('div', { class: 'table-wrap' }, h('table', {},
        h('thead', {}, h('tr', {}, ['Date', 'Pièce', 'Libellé', '=Débit', '=Crédit', '=Solde'].map((c) => h('th', { scope: 'col', class: c.startsWith('=') ? 'num' : '' }, c.replace('=', ''))))),
        h('tbody', {}, r.lines.map((l) => h('tr', {}, h('td', {}, dayFr(l.date)), h('td', {}, l.number), h('td', {}, l.label), centsCell(l.debitCents), centsCell(l.creditCents), h('td', { class: 'num' }, amountText(l.balanceCents))))))) : h('p', { class: 'muted' }, 'Aucune écriture validée sur ce compte.'));
    } catch (err) { slot.replaceChildren(h('p', { class: 'form-error' }, err.message)); }
  }
  select.addEventListener('change', show);
  await show();
  return [...ledgerHead('#/comptabilite/grand-livre'), h('section', { class: 'card' }, h('h2', {}, 'Grand livre'), field('Compte', select), slot)];
}

async function chartView(session) {
  const { accounts } = await api('ledger.accounts');
  const message = h('p', { role: 'status' });
  const form = h('form', { class: 'card form', novalidate: true, onsubmit: async (ev) => {
    ev.preventDefault();
    try { await api('ledger.addAccount', { account: form.elements.account.value, label: form.elements.label.value }); window.dispatchEvent(new HashChangeEvent('hashchange')); }
    catch (err) { message.className = 'form-error'; message.textContent = err.message; }
  } }, h('h2', {}, 'Ajouter un compte'),
    h('div', { class: 'form-grid' }, field('Numéro', h('input', { name: 'account', inputmode: 'numeric', maxlength: 8 })), field('Intitulé', h('input', { name: 'label', maxlength: 80 }))),
    message, h('div', { class: 'form-foot' }, h('button', { class: 'btn', type: 'submit' }, 'Ajouter le compte')));
  return [
    ...ledgerHead('#/comptabilite/plan'),
    session.permissions.includes('ledger:validate') && form,
    h('section', { class: 'card' }, h('h2', {}, `Plan comptable (${accounts.length} comptes)`),
      h('div', {}, accounts.map((a) => h('div', { class: 'row' }, h('p', { class: 'row-main' }, h('strong', {}, a.account), ' ', a.label), h('span', { class: 'status' }, a.type)))))
  ];
}

export const PAGES = {
  '/banque': bankView,
  '/factures': invoicesView,
  '/projets': eventsView,
  '/tva': vatView,
  '/deplacements': tripsView,
  '/comptabilite': ledgerView,
  '/comptabilite/balance': balanceView,
  '/comptabilite/grand-livre': accountLedgerView,
  '/comptabilite/plan': chartView
};
