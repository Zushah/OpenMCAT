import { getShortcuts } from "../data/shortcuts.js";
import { icon } from "./icons.js";
import { createDialogClose, createElement } from "../utils.js";

export const createShortcutsButton = (onClick) => {
    const button = createElement("button", "btn btn-ghost shortcuts-trigger");
    button.type = "button";
    button.dataset.shortcutsTrigger = "";
    button.append(icon("keyboard", { size: 16 }), createElement("kbd", "", "?"), createElement("span", "", "for keyboard shortcuts"));
    button.addEventListener("click", onClick);
    return button;
};

export const renderShortcutsModal = (actions, scope, conditions = {}) => {
    const overlay = createElement("section", "generation-pipeline-overlay shortcuts-overlay");
    overlay.setAttribute("role", "presentation");
    overlay.addEventListener("click", (event) => { if (event.target === overlay) actions.closeShortcuts(); });
    const panel = createElement("section", "generation-pipeline-panel shortcuts-panel");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "shortcuts-heading");
    panel.addEventListener("click", (event) => event.stopPropagation());
    const top = createElement("div", "generation-pipeline-top");
    const heading = createElement("h2", "", "Keyboard shortcuts");
    heading.id = "shortcuts-heading";
    heading.tabIndex = -1;
    top.append(heading, createDialogClose("Close keyboard shortcuts", () => actions.closeShortcuts()));
    const list = createElement("dl", "shortcuts-list");
    getShortcuts(scope, conditions).forEach((shortcut) => {
        const row = createElement("div", "shortcuts-row");
        row.dataset.shortcut = shortcut.id;
        const keys = createElement("dt", "shortcuts-keys");
        const visible = createElement("span", "shortcuts-kbds");
        visible.setAttribute("aria-hidden", "true");
        shortcut.keys.forEach((key) => visible.append(createElement("kbd", "", key)));
        keys.append(visible, createElement("span", "visually-hidden", shortcut.spoken));
        row.append(keys, createElement("dd", "", shortcut.label));
        list.append(row);
    });
    panel.append(top, list);
    overlay.append(panel);
    return overlay;
};
