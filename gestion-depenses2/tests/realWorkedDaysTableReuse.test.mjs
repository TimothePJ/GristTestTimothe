// « Reel - Pointage » ne depend que des jours reels de l'equipe. La frise le
// redessinait pourtant a chaque cran de zoom : le DOM n'est plus reecrit quand le
// contenu serait identique, et il l'est toujours des qu'une donnee change.
import test from "node:test";
import assert from "node:assert/strict";

class FakeElement {}
globalThis.HTMLElement = FakeElement;

class FakeBoard extends FakeElement {
  constructor() {
    super();
    this.writes = 0;
    this.html = "";
    this.root = null;
  }

  set innerHTML(value) {
    this.writes += 1;
    this.html = String(value);
    // Chaque ecriture cree un nouveau premier element, comme le navigateur.
    this.root = this.html.trim() ? { from: this.writes } : null;
  }

  get innerHTML() {
    return this.html;
  }

  get firstElementChild() {
    return this.root;
  }
}

const { renderRealWorkedDaysTable, clearRealWorkedDaysTable } = await import(
  "../assets/js/ui/realWorkedDaysTable.js"
);

function makeProject(aliceJanuary = 5) {
  return {
    id: 1,
    workers: [
      { id: 10, name: "Alice", role: "Ingenieur", workedDays: { "2026-01": aliceJanuary, "2026-02": 3 } },
      { id: 11, name: "Bruno", role: "Projeteur", workedDays: { "2026-01": 2 } },
    ],
  };
}

test("memes donnees (objets neufs) : le tableau n'est pas reecrit", () => {
  const board = new FakeBoard();
  renderRealWorkedDaysTable(board, makeProject());
  assert.equal(board.writes, 1);
  assert.match(board.html, /Alice/);

  // Ce que fait un cran de zoom : meme projet, rappel du rendu.
  renderRealWorkedDaysTable(board, makeProject());
  renderRealWorkedDaysTable(board, makeProject());
  assert.equal(board.writes, 1, "aucune reecriture pour un contenu identique");
});

test("un jour pointe change : le tableau est reecrit", () => {
  const board = new FakeBoard();
  renderRealWorkedDaysTable(board, makeProject(5));
  renderRealWorkedDaysTable(board, makeProject(6));
  assert.equal(board.writes, 2);
  assert.match(board.html, />\s*6\s*</);
});

test("vide puis redessine : le tableau revient", () => {
  const board = new FakeBoard();
  renderRealWorkedDaysTable(board, makeProject());
  clearRealWorkedDaysTable(board);
  assert.equal(board.html, "");
  renderRealWorkedDaysTable(board, makeProject());
  assert.equal(board.writes, 3, "apres un effacement, le meme contenu est reecrit");
  assert.match(board.html, /Alice/);
});

test("contenu remplace par un autre code : le tableau est reecrit", () => {
  const board = new FakeBoard();
  renderRealWorkedDaysTable(board, makeProject());
  board.innerHTML = "<p>autre chose</p>";
  renderRealWorkedDaysTable(board, makeProject());
  assert.equal(board.writes, 3);
  assert.match(board.html, /Alice/);
});

test("deux blocs distincts ne partagent pas leur memoire", () => {
  const first = new FakeBoard();
  const second = new FakeBoard();
  renderRealWorkedDaysTable(first, makeProject());
  renderRealWorkedDaysTable(second, makeProject());
  assert.equal(first.writes, 1);
  assert.equal(second.writes, 1);
});

test("projet sans jour reel : l'etat vide n'est ecrit qu'une fois", () => {
  const board = new FakeBoard();
  const empty = { id: 2, workers: [] };
  renderRealWorkedDaysTable(board, empty);
  renderRealWorkedDaysTable(board, { ...empty });
  assert.equal(board.writes, 1);
  assert.match(board.html, /Aucun jour reel/);
  renderRealWorkedDaysTable(board, makeProject());
  assert.equal(board.writes, 2);
});
