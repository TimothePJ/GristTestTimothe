// Chart.js fixe l'heure de depart d'une animation au moment ou le graphique est
// cree. Or le widget cree ses graphiques au milieu d'un long rendu (frise,
// tableaux, autres graphiques) : quand la premiere image s'affiche, 300 a 500 ms
// plus tard, l'animation (1 s, tres rapide au debut) est deja faite aux trois
// quarts, et l'on ne voit qu'un saut.
//
// Ce plugin retient le premier dessin de chaque graphique et le lance a la
// premiere image libre, un graphique par image : chaque animation joue en entier,
// depuis le debut, sur un fil principal libre. Les graphiques apparaissent en
// cascade, dans l'ordre ou ils ont ete crees (du haut vers le bas de la page).
//
// Chart.js le permet sans rien toucher a ses rouages : un plugin qui renvoie
// false a beforeRender annule le dessin, et un update() ulterieur repart de
// l'etat initial des elements (jamais dessine) avec une heure de depart neuve.
export function createDeferredFirstAnimationPlugin({
  requestFrame = (callback) => globalThis.requestAnimationFrame(callback),
} = {}) {
  // undefined : jamais vu ; "waiting" : premier dessin retenu ; "started" : libre.
  const states = new WeakMap();
  const queue = [];
  let scheduled = false;

  function schedule() {
    if (scheduled || !queue.length) return;
    scheduled = true;
    requestFrame(pump);
  }

  function pump() {
    scheduled = false;
    while (queue.length) {
      const chart = queue.shift();
      // Detruit entre-temps (canvas rendu) ou deja lance par le widget lui-meme.
      if (states.get(chart) !== "waiting" || !chart.canvas) continue;
      try {
        chart.update();
      } catch (error) {
        states.set(chart, "started");
        console.warn("Animation du graphique impossible :", error);
      }
      break;
    }
    schedule();
  }

  return {
    id: "deferredFirstAnimation",
    beforeRender(chart) {
      const state = states.get(chart);
      if (state === undefined) {
        states.set(chart, "waiting");
        queue.push(chart);
        schedule();
        return false;
      }
      // Premier dessin demande par la file, ou par le widget avant elle (une
      // legende cliquee, par exemple) : le graphique est libre desormais.
      if (state === "waiting") states.set(chart, "started");
      return true;
    },
  };
}
