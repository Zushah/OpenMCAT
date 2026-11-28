export const SHORTCUTS = [
    { id: "select", scopes: ["practice"], keys: ["A", "B", "C", "D"], spoken: "A, B, C, or D", label: "Select an answer" },
    { id: "confidence", scopes: ["practice"], keys: ["1", "2", "3", "4", "5"], spoken: "1 through 5", label: "Set confidence" },
    { id: "submit", scopes: ["practice"], keys: ["Enter"], spoken: "Enter", label: "Submit the answer" },
    { id: "move", scopes: ["practice", "review"], keys: ["←", "→"], spoken: "Left or Right arrow", label: "Previous or next question" },
    { id: "navigation", scopes: ["practice"], keys: ["N"], spoken: "N", label: "Open navigation", when: "beforeReviewPoint" },
    { id: "review", scopes: ["practice"], keys: ["R"], spoken: "R", label: "Open the review panel", when: "afterReviewPoint" },
    { id: "flag", scopes: ["practice"], keys: ["F"], spoken: "F", label: "Flag the question" },
    { id: "highlight", scopes: ["practice"], keys: ["H"], spoken: "H", label: "Highlight the selected text" },
    { id: "strikethrough", scopes: ["practice"], keys: ["S"], spoken: "S", label: "Strike through the selected text" },
    { id: "periodic", scopes: ["practice", "review"], keys: ["P"], spoken: "P", label: "Open or close the periodic table", when: "periodicTable" },
    { id: "shortcuts", scopes: ["practice", "review"], keys: ["?"], spoken: "Question mark", label: "Show or hide keyboard shortcuts" },
    { id: "close", scopes: ["practice", "review"], keys: ["Esc"], spoken: "Escape", label: "Close a dialog" }
];

const matchesCondition = (when, { hasReachedReviewPoint = false, hasPeriodicTable = false } = {}) => {
    if (when === "beforeReviewPoint") return !hasReachedReviewPoint;
    if (when === "afterReviewPoint") return hasReachedReviewPoint;
    if (when === "periodicTable") return hasPeriodicTable;
    return true;
};

export const getShortcuts = (scope, conditions = {}) => SHORTCUTS.filter((shortcut) => shortcut.scopes.includes(scope) && matchesCondition(shortcut.when, conditions));
