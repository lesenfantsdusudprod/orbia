/**
 * À lancer depuis l'éditeur Apps Script après avoir rempli les propriétés de script.
 * Déclenche aussi la demande d'autorisation Google. N'écrit rien.
 */
function orbiaCheckSetup() {
  const props = PropertiesService.getScriptProperties();
  UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=test', { muteHttpExceptions: true });
  // Vrais essais d'écriture : une simple lecture ne prouve pas le droit de créer.
  DriveApp.createFolder('Orbia - test d\u2019autorisation').setTrashed(true);
  ScriptApp.getProjectTriggers();
  DriveApp.getFileById(SpreadsheetApp.create('Orbia - test d\u2019autorisation').getId()).setTrashed(true);
  // Le journal complet est dans le classeur : on ne garde que les 30 derniers ici,
  // pour que la liste des propriétés reste modifiable dans l'éditeur.
  Object.keys(props.getProperties()).forEach((key) => {
    const slot = key.indexOf(PROP.LOG_PREFIX) === 0 ? Number(key.slice(PROP.LOG_PREFIX.length)) : -1;
    if (slot >= LIMITS.LOG_SLOTS) props.deleteProperty(key);
  });
  if (!props.getProperty(PROP.PUBLIC_URL)) {
    const url = serverUrl_();
    if (/\/exec$/.test(url)) props.setProperty(PROP.PUBLIC_URL, url);
  }
  console.log('Adresse du serveur : ' + (props.getProperty(PROP.PUBLIC_URL) || 'introuvable, déployez d\u2019abord le projet'));
  const admin = props.getProperty(PROP.BOOTSTRAP_ADMIN) || ownerEmail_();
  if (!admin) {
    console.log('Administrateur introuvable : ajoutez la propriété ' + PROP.BOOTSTRAP_ADMIN + '.');
    return;
  }
  console.log('Configuration complète. Version ' + ORBIA_VERSION + '. Premier administrateur : ' + admin + '.');
  console.log(props.getProperty(PROP.PUBLIC_URL)
    ? 'Déjà déployé : pour une mise à jour, Gérer les déploiements, crayon, Nouvelle version.'
    : 'Étape suivante : Déployer > Nouveau déploiement > Application Web, Exécuter en tant que Moi, Accès Tout le monde.');
}
