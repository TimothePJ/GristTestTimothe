// « Editer » retenu par service, le temps de la session : en revenant sur un service, on
// retrouve l'état qu'on y avait laissé ; un service jamais édité s'ouvre verrouillé.
// Module pur : rien n'est stocké hors de la page, un rechargement repart verrouillé partout.
export function createServiceEditingMemory() {
  const enabledByService = new Map();
  return {
    // On quitte `previousService` avec « Editer » dans l'état `currentEnabled` : rend l'état
    // à prendre sur `nextService`.
    switchService(previousService, nextService, currentEnabled) {
      enabledByService.set(String(previousService ?? ""), Boolean(currentEnabled));
      return enabledByService.get(String(nextService ?? "")) === true;
    },
  };
}
