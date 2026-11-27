import { ELEMENTS } from "../data/elements.js";
import { createDialogClose, createElement } from "../utils.js";

const SERIES = [
    { row: 1, label: "Lanthanides", range: "57-71", first: 57, period: 6 },
    { row: 2, label: "Actinides", range: "89-103", first: 89, period: 7 }
];

const SERIES_GRID_ROW_OFFSET = 8;

export const isPeriodicTableSession = (session) => (session?.generatedSession?.session?.sectionId ?? session?.config?.sectionId) === "cp";

const getElementLabel = (element) => element.massLabel.startsWith("[") ? `${element.name}, atomic number ${element.number}, mass number of longest-lived isotope ${element.mass}` : `${element.name}, atomic number ${element.number}, atomic mass ${element.massLabel}`;

const getElementPosition = (element) => {
    if (element.seriesRow) {
        const series = SERIES.find((item) => item.row === element.seriesRow);
        return { row: SERIES_GRID_ROW_OFFSET + element.seriesRow, column: 3 + element.number - series.first };
    }
    return { row: element.period, column: element.group };
};

const createElementCell = (element) => {
    const cell = createElement("li", "periodic-cell");
    const position = getElementPosition(element);
    cell.style.gridRow = String(position.row);
    cell.style.gridColumn = String(position.column);
    cell.setAttribute("aria-label", getElementLabel(element));
    const number = createElement("span", "periodic-number", String(element.number));
    const symbol = createElement("span", "periodic-symbol", element.symbol);
    const mass = createElement("span", "periodic-mass", element.massLabel);
    [number, symbol, mass].forEach((part) => part.setAttribute("aria-hidden", "true"));
    cell.append(number, symbol, mass);
    return cell;
};

const createSeriesMarkers = () => SERIES.flatMap((series) => {
    const placeholder = createElement("div", "periodic-cell periodic-placeholder", series.range);
    placeholder.style.gridRow = String(series.period);
    placeholder.style.gridColumn = "3";
    const label = createElement("div", "periodic-series-label", series.label);
    label.style.gridRow = String(SERIES_GRID_ROW_OFFSET + series.row);
    label.style.gridColumn = "1 / span 2";
    [placeholder, label].forEach((marker) => marker.setAttribute("aria-hidden", "true"));
    return [placeholder, label];
});

export const createPeriodicTableButton = (onClick) => {
    const button = createElement("button", "btn btn-tool");
    button.type = "button";
    button.title = "Open the periodic table (P)";
    button.dataset.periodicTrigger = "";
    const kbd = createElement("kbd", "", "P");
    kbd.setAttribute("aria-hidden", "true");
    button.append(createElement("span", "", "Periodic table"), kbd);
    button.addEventListener("click", onClick);
    return button;
};

export const renderPeriodicTableModal = (actions) => {
    const overlay = createElement("section", "generation-pipeline-overlay periodic-table-overlay");
    overlay.setAttribute("role", "presentation");
    overlay.addEventListener("click", (event) => { if (event.target === overlay) actions.closePeriodicTable(); });
    const panel = createElement("section", "generation-pipeline-panel periodic-table-panel");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "periodic-table-heading");
    panel.addEventListener("click", (event) => event.stopPropagation());
    const top = createElement("div", "generation-pipeline-top");
    const heading = createElement("h2", "", "Periodic table");
    heading.id = "periodic-table-heading";
    heading.tabIndex = -1;
    top.append(heading, createDialogClose("Close periodic table", () => actions.closePeriodicTable()));
    const scroller = createElement("div", "table-wrap periodic-table-scroll");
    scroller.dataset.scrollKey = "periodic-table";
    const grid = createElement("div", "periodic-grid");
    const list = createElement("ol", "periodic-list");
    list.setAttribute("role", "list");
    list.setAttribute("aria-label", "Elements");
    ELEMENTS.forEach((element) => list.append(createElementCell(element)));
    grid.append(list, ...createSeriesMarkers());
    scroller.append(grid);
    const note = createElement("p", "tiny periodic-table-note", "Each cell shows the atomic number, symbol, and atomic mass. Bracketed masses are mass numbers of the longest-lived isotopes.");
    panel.append(top, scroller, note);
    overlay.append(panel);
    return overlay;
};
