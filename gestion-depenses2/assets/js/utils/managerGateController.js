// Enchaînement d'ouverture et de fermeture de la porte du suivi des dépenses.
// Module pur : ni window ni DOM. main.js lui fournit les gestes (poser ou retirer
// les surveillances, afficher le panneau, recharger).
import { getManagerGateSignature, resolveManagerGate } from "./managerAccess.js";

export function createManagerGateController({
  readContextState,
  onOpen,
  onClose,
  onClosedByContext,
  onReopen,
  schedule = (fn) => setTimeout(fn, 0),
}) {
  let ready = false;
  let signature = null;
  let reopenScheduled = false;

  const readGate = () => resolveManagerGate(readContextState());

  // Appelé par chaque chargement : la porte qu'il a vue devient la référence.
  // Un geste qui lève (poser ou arrêter une surveillance) ne doit pas empêcher
  // l'appelant d'afficher le panneau : l'erreur est journalisée, la porte rendue.
  function evaluate() {
    const gate = readGate();
    signature = getManagerGateSignature(gate);
    try {
      if (gate.open) onOpen(gate);
      else onClose(gate);
    } catch (error) {
      console.error("Erreur ouverture ou fermeture de la porte gestion-depenses2 :", error);
    }
    return gate;
  }

  // Au tour suivant, un chargement a pu évaluer la porte (choix d'un projet dans
  // la liste) ou l'état a pu revenir en arrière : dans les deux cas, rien à faire.
  function reopenIfStillChanged() {
    reopenScheduled = false;
    if (getManagerGateSignature(readGate()) === signature) return;
    const gate = evaluate();
    if (gate.open) onReopen(gate);
    else onClosedByContext(gate);
  }

  function handleContextChange() {
    if (!ready) return;
    const gate = readGate();
    if (getManagerGateSignature(gate) === signature) return;
    if (!gate.open) {
      // Fermer n'attend pas : plus rien ne doit être lu ni montré.
      onClosedByContext(evaluate());
      return;
    }
    // Ouvrir attend le tour suivant : le runtime prévient avant de relire ses
    // tables, et le geste qui a changé le projet lance souvent lui-même un chargement.
    if (reopenScheduled) return;
    reopenScheduled = true;
    schedule(reopenIfStillChanged);
  }

  return {
    evaluate,
    handleContextChange,
    // Oublie l'empreinte : la prochaine notification agit, même à état égal
    // (une réouverture dont le chargement a échoué).
    invalidate() {
      signature = null;
    },
    markReady() {
      ready = true;
    },
  };
}
