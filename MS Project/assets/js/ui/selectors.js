import { state, setState } from "../state.js";

// `options` : [{ value, label }] — le planning (nom de son fichier) et le projet auquel il
// appartient, qui est ce que la liste affiche.
function fillSelect(selectEl, options, placeholder, selectedValue = "") {
  selectEl.innerHTML = "";

  const first = document.createElement("option");
  first.value = "";
  first.textContent = placeholder;
  selectEl.appendChild(first);

  for (const { value, label } of options) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    selectEl.appendChild(option);
  }

  selectEl.value = selectedValue;
  if (selectEl.value !== selectedValue) {
    selectEl.value = "";
  }
  showSelectedPlanningName(selectEl);
}

// La liste montre des projets : le nom du fichier du planning choisi reste lisible au survol.
function showSelectedPlanningName(selectEl) {
  selectEl.title = selectEl.value ? `Planning : ${selectEl.value}` : "";
}

function getProjectSelect() {
  const projectSelect = document.getElementById("projectDropdown");
  if (!projectSelect) {
    throw new Error("Dropdown projet introuvable (#projectDropdown).");
  }
  return projectSelect;
}

export function updateProjectSelector(projectOptions, selectedValue = "") {
  const projectSelect = getProjectSelect();
  projectSelect.disabled = false;

  fillSelect(projectSelect, projectOptions, "Choisir un projet", selectedValue);
  return projectSelect.value;
}

export function initProjectSelector(projectOptions, { onChange } = {}) {
  const projectSelect = getProjectSelect();
  state.selectedProject = "";

  updateProjectSelector(projectOptions, "");

  projectSelect.addEventListener("change", () => {
    showSelectedPlanningName(projectSelect);
    setState({ selectedProject: projectSelect.value });
    onChange?.({ ...state });
  });

  onChange?.({ ...state });
}
