// Liens de dates (Synthèse) dans la liste de plans : une date posée, changée ou effacée sur un
// indice est recopiée sur les documents liés (même zone, même étage, même indice), dans un second
// envoi juste après celui de la date saisie. Règles : shared/document-date-links-core.js.
// Une erreur ici ne fait jamais échouer la date saisie : elle est captée et signalée par un message.
(function initListePlanDateLinks() {
  "use strict";

  const TABLE = "ListePlan_NDC_COF";
  const MESSAGE_DELAY_MS = 6000;
  // Attente maximale de la lecture des liens avant l'envoi de la date saisie.
  const LINKS_TIMEOUT_MS = 5000;
  // N° cités au plus dans « sans document lié », puis « … et k autres ».
  const MISSING_SHOWN = 5;
  // Après un échec la case montre déjà la date : la ressaisir ne recopie rien (date inchangée).
  // La reprise passe donc par le rattrapage de la fenêtre « Paramètres ».
  const UNAVAILABLE_MESSAGE = "Liens de dates indisponibles : date non recopiée. Rechargez la page puis utilisez « Paramètre » → « Recopier les dates manquantes ».";
  const SEND_FAILED_MESSAGE = "Date non recopiée sur le document lié : rechargez la page puis utilisez « Paramètre » → « Recopier les dates manquantes ».";

  // Liens lus dans Projets2, par « projet|service », gardés jusqu'à invalidate().
  const linksCache = new Map();
  let messageTimer = null;

  const fold = (value) => GristDocumentCodification.foldText(normalizeText(value));
  const cacheKey = (project, service) => `${normalizeDocumentIdentityText(project)}|${fold(service)}`;
  const documentsLabel = (count) => (count === 1 ? "1 document lié" : `${count} documents liés`);

  // Message près des boutons. Un message d'échec (error) s'affiche en rouge (.export-status.is-error)
  // et reste jusqu'au message suivant ; les autres s'effacent au bout de 6 s.
  function showMessage(text, { error = false } = {}) {
    const status = document.getElementById("dateLinksStatus");
    if (!status) return;
    if (messageTimer !== null) window.clearTimeout(messageTimer);
    messageTimer = null;
    status.textContent = text || "";
    const isError = Boolean(text) && error;
    if (isError) status.classList.add("is-error");
    else status.classList.remove("is-error");
    if (!text || isError) return;
    messageTimer = window.setTimeout(() => {
      status.textContent = "";
      messageTimer = null;
    }, MESSAGE_DELAY_MS);
  }

  const showError = (text) => showMessage(text, { error: true });

  // Lignes ListePlan du projet et du service, au format du noyau (date AAAA-MM-JJ ou null).
  function toLinkRows(records, { project, projectId = null, service } = {}) {
    const wantedService = fold(service);
    return (records || [])
      .filter((record) =>
        fold(record?.Service) === wantedService &&
        matchesProjectValue(record?.Nom_projet, project, projectId)
      )
      .map((record) => ({
        id: record.id,
        number: normalizeText(record.NumeroDocument),
        designation: normalizeText(record.Designation),
        type: normalizeText(record.Type_document),
        zone: getRecordZone(record),
        service: normalizeText(record.Service),
        indice: normalizeText(record.Indice),
        date: toGristDateValue(record.DateDiffusion)
      }));
  }

  // Liens du projet (config Synthèse de Projets2.Codification) : une lecture, puis le cache.
  // Une lecture qui échoue n'est pas gardée : le geste suivant relit.
  function loadLinks(project, service) {
    const key = cacheKey(project, service);
    if (linksCache.has(key)) return linksCache.get(key).pending;

    const pending = grist.docApi.fetchTable("Projets2").then((raw) => {
      const wanted = normalizeDocumentIdentityText(project);
      const rows = normalizeRows(raw).filter((row) => normalizeDocumentIdentityText(row.Nom_de_projet) === wanted);
      const projectId = rows[0]?.id ?? null;
      const codification = rows.map((row) => row.Codification).find((value) => normalizeText(value));
      const { config, invalid } = codification
        ? GristDocumentCodification.getServiceCodification(codification, service)
        : { config: null, invalid: false };
      if (invalid) return { invalid: true };
      return { projectId, index: GristDocumentDateLinks.createLinkIndex(config) };
    });
    const entry = { project, service, pending };
    linksCache.set(key, entry);
    pending.catch(() => {
      if (linksCache.get(key) === entry) linksCache.delete(key);
    });
    return pending;
  }

  // Liens attendus avant l'envoi de la date saisie, au plus LINKS_TIMEOUT_MS : au-delà, l'attente
  // échoue (la date saisie part sans copie) et l'entrée en cache est retirée, pour que la lecture
  // suivante reparte de zéro au lieu d'attendre la même lecture bloquée.
  function waitLinks(project, service) {
    const key = cacheKey(project, service);
    const pending = loadLinks(project, service);
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        if (linksCache.get(key)?.pending === pending) linksCache.delete(key);
        reject(new Error(`lecture de Projets2 sans réponse après ${LINKS_TIMEOUT_MS} ms`));
      }, LINKS_TIMEOUT_MS);
      pending.then(
        (links) => {
          window.clearTimeout(timer);
          resolve(links);
        },
        (err) => {
          window.clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  // Projets2 a changé (le relais y écrit à chaque écriture ListePlan) : on vide le cache et on
  // relance aussitôt, sans l'attendre, la lecture des liens déjà connus ; le geste suivant
  // attend cette lecture au lieu d'en commencer une. Un échec est signalé en console, pas gardé.
  function invalidate() {
    const known = [...linksCache.values()];
    linksCache.clear();
    for (const { project, service } of known) {
      loadLinks(project, service).catch((err) => {
        console.error("Liens de dates : relecture de Projets2 échouée :", err);
      });
    }
  }

  // Au plus MISSING_SHOWN N° cités, puis « … et k autres ».
  function missingList(missing) {
    const shown = missing.slice(0, MISSING_SHOWN).join(", ");
    const more = missing.length - MISSING_SHOWN;
    return more > 0 ? `${shown} … et ${more} ${more === 1 ? "autre" : "autres"}` : shown;
  }

  function buildMessage(date, written, missing) {
    if (!date) return written.length ? `Date supprimée aussi sur ${documentsLabel(written.length)}` : "";
    const missingText = missingList(missing);
    if (!written.length) return missing.length ? `Sans document lié : ${missingText}` : "";
    const copied = `Date recopiée sur ${documentsLabel(written.length)}`;
    return missing.length ? `${copied} · sans document lié : ${missingText}` : copied;
  }

  // Actions de recopie pour les cases que la saisie modifie (lues dans window.records, état
  // d'avant la saisie). null : rien à recopier ni à dire (aucune lecture hors Synthèse).
  async function collectForCells(cells, isoDate) {
    try {
      const date = isoDate ? toGristDateValue(isoDate) : null;
      // Une date illisible n'est ni une date ni un effacement : rien à recopier.
      if (isoDate && !date) return null;
      const records = window.records || [];
      // Lignes de toutes les cases effacées par le geste (affichant une date ou non) : le noyau
      // ne doit pas les compter comme restantes (un document lié garde toujours une ligne).
      const clearedIds = new Set();

      const groups = new Map();
      for (const td of cells || []) {
        const cell = getDateCellContext(td);
        if (!GristDocumentCodification.isCodificationService(cell.service)) continue;
        const shown = td.textContent.trim();
        if (date) {
          // Remettre la date déjà affichée ne touche pas le document lié.
          if (toGristDateValue(shown) === date) continue;
        } else {
          getDateCellRecordIds(td).forEach((id) => clearedIds.add(id));
          // Effacer une case qui n'affichait pas de date ne touche pas le document lié.
          if (!shown) continue;
        }
        const key = cacheKey(cell.nomProjet, cell.service);
        if (!groups.has(key)) groups.set(key, { project: cell.nomProjet, service: cell.service, changes: [] });
        groups.get(key).changes.push({ number: cell.numDocument, indice: cell.indice, date });
      }
      if (!groups.size) return null;
      const linkRecords = clearedIds.size
        ? records.filter((record) => !clearedIds.has(Number(record.id)))
        : records;

      const upserts = [];
      const deletes = [];
      const written = [];
      const missing = [];
      for (const group of groups.values()) {
        const links = await waitLinks(group.project, group.service);
        if (links.invalid) {
          showError(UNAVAILABLE_MESSAGE);
          return null;
        }
        const result = GristDocumentDateLinks.buildLinkedDateActions({
          rows: toLinkRows(linkRecords, { project: group.project, projectId: links.projectId, service: group.service }),
          index: links.index,
          changes: group.changes,
          table: TABLE,
          projectValue: group.project
        });
        upserts.push(...result.upserts);
        deletes.push(...result.deletes);
        written.push(...result.written);
        missing.push(...result.missing);
      }

      const message = buildMessage(date, written, missing);
      if (!upserts.length && !deletes.length && !message) return null;
      return { upserts, deletes, message };
    } catch (err) {
      console.error("Liens de dates indisponibles :", err);
      showError(UNAVAILABLE_MESSAGE);
      return null;
    }
  }

  // Second envoi, juste après la date saisie. Jamais d'exception : un échec est signalé.
  async function send(linked) {
    if (!linked) return;
    const actions = [...(linked.upserts || []), ...(linked.deletes || [])];
    if (actions.length) {
      try {
        await grist.docApi.applyUserActions(actions);
      } catch (err) {
        console.error("Recopie de la date sur le document lié échouée :", err);
        showError(SEND_FAILED_MESSAGE);
        return;
      }
    }
    if (linked.message) showMessage(linked.message);
  }

  window.ListePlanDateLinks = {
    collectForCells,
    send,
    toLinkRows,
    invalidate,
    showMessage
  };
})();
