import test from "node:test";
import assert from "node:assert/strict";

import {
  renderTeamSummary,
  setTeamManagementSummaryDisplayMode,
} from "../assets/js/ui/expenseTimeline.js";

class FakeHTMLElement {
  constructor() {
    this.innerHTML = "";
  }
}

globalThis.HTMLElement = FakeHTMLElement;

function worker(id, name, dailyRate, provisional, real) {
  return {
    id,
    name,
    role: "Ingenieur",
    dailyRate,
    provisionalDays: { "2026-01": provisional },
    workedDays: { "2026-01": real },
  };
}

function renderSummary(project, displayMode = "currency") {
  setTeamManagementSummaryDisplayMode(displayMode);
  const board = new FakeHTMLElement();
  renderTeamSummary(board, project);
  setTeamManagementSummaryDisplayMode("currency");
  return board.innerHTML;
}

// Largeur de la barre d'une ligne (Previsionnel ou Reel), en % de la largeur dispo.
function getBarWidth(html, kindKey) {
  const row = html.split(`team-summary-row--${kindKey}`)[1] || "";
  const match = row.match(/class="team-summary-bar"\s+style="width:([\d.]+)%/);
  assert.ok(match, `barre ${kindKey} introuvable ou sans largeur`);
  return Number(match[1]);
}

test("Synthese equipe : le reel plus petit que le prevu donne une barre plus courte", () => {
  const html = renderSummary({
    workers: [worker(1, "Alice", 500, 10, 4), worker(2, "Bob", 500, 10, 6)],
  });

  // Prevu 10 000 EUR, reel 5 000 EUR : meme echelle, la barre reelle fait la moitie.
  assert.equal(getBarWidth(html, "provisional"), 100);
  assert.equal(getBarWidth(html, "real"), 50);
});

test("Synthese equipe : un reel qui depasse le prevu raccourcit la barre du prevu", () => {
  const html = renderSummary({
    workers: [worker(1, "Alice", 400, 5, 10), worker(2, "Bob", 400, 5, 10)],
  });

  assert.equal(getBarWidth(html, "provisional"), 50);
  assert.equal(getBarWidth(html, "real"), 100);
});

test("Synthese equipe : en jours, l'echelle commune suit les jours et non les euros", () => {
  // En euros : prevu 1 000 x 10 = 10 000, reel 1 000 x 2 + 100 x 18 = 3 800.
  // En jours : prevu 10 j, reel 20 j.
  const project = {
    workers: [worker(1, "Alice", 1000, 10, 2), worker(2, "Bob", 100, 0, 18)],
  };

  const daysHtml = renderSummary(project, "days");
  assert.equal(getBarWidth(daysHtml, "provisional"), 50);
  assert.equal(getBarWidth(daysHtml, "real"), 100);

  const currencyHtml = renderSummary(project, "currency");
  assert.equal(getBarWidth(currencyHtml, "provisional"), 100);
  assert.equal(getBarWidth(currencyHtml, "real"), 38);
});

test("Synthese equipe : pas d'etiquette dans un segment trop etroit a l'echelle commune", () => {
  // Reel : Alice 1 j sur 2 j, soit la moitie de SA barre, mais 1 j sur 20 j
  // de l'echelle commune (5 %) : trop etroit pour y ecrire la valeur.
  const html = renderSummary(
    { workers: [worker(1, "Alice", 100, 10, 1), worker(2, "Bob", 100, 10, 1)] },
    "days"
  );
  const realRow = html.split("team-summary-row--real")[1] || "";

  assert.equal(getBarWidth(html, "real"), 10);
  assert.doesNotMatch(realRow, /team-summary-segment-label/);
});
