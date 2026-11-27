import { createProgressBar } from "../components/progress.js";
import { createHighlightableText, getQuestionHighlightScopeKey, getQuestionStemHighlightKey } from "../components/highlights.js";
import { appendStimulusContent, createChoiceCard, createPassageCard, createPassageMetadataById } from "../components/questions.js";
import { formatDurationMs } from "../components/timer.js";
import { icon } from "../components/icons.js";
import { createResumeCard } from "../components/resume.js";
import { getResumableInfo } from "../storage/progress.js";
import { DEFAULT_SECONDS_PER_QUESTION } from "../data/defaults.js";
import { isPeriodicTableSession, renderPeriodicTableModal } from "../components/periodic.js";
import { cb } from "../utils.js";

const LOW_TIME_THRESHOLD_MS = 15000;

const computeTimerText = (mode, submitted, elapsedMs, maxMs) => {
    if (mode === "timed") {
        const remainingMs = maxMs - elapsedMs;
        if (remainingMs <= 0 && !submitted) return { label: "Time expired", value: `(${formatDurationMs(elapsedMs)} elapsed)`, expired: true, low: false };
        return { label: "Time left", value: formatDurationMs(cb.stat.max([0, remainingMs])), expired: false, low: !submitted && remainingMs <= LOW_TIME_THRESHOLD_MS };
    }
    return { label: "Time elapsed", value: formatDurationMs(elapsedMs), expired: false, low: false };
};

const setTimerContent = (timerElement, label, value) => {
    const strong = document.createElement("strong");
    strong.textContent = value;
    timerElement.replaceChildren(document.createTextNode(`${label} `), strong);
};

const safeElapsedMs = (value) => {
    const number = Number(value ?? 0);
    return Number.isFinite(number) ? cb.stat.max([0, number]) : 0;
};

export const updatePracticeTimerElement = (timerElement, nowMs = Date.now()) => {
    if (!timerElement) return;
    const mode = timerElement.dataset.timingMode || "untimed";
    const submitted = timerElement.dataset.submitted === "true";
    const startedAtMs = Number(timerElement.dataset.startedAtMs || nowMs);
    const storedElapsedMs = safeElapsedMs(timerElement.dataset.elapsedMs);
    const maxMs = Number(timerElement.dataset.maxMs || 0);
    const elapsedMs = submitted ? storedElapsedMs : storedElapsedMs + cb.stat.max([0, nowMs - startedAtMs]);
    const timerInfo = computeTimerText(mode, submitted, elapsedMs, maxMs);
    setTimerContent(timerElement, timerInfo.label, timerInfo.value);
    timerElement.className = `session-timer-text${timerInfo.expired ? " is-expired" : ""}${timerInfo.low ? " is-low" : ""}`;
};

export const updatePracticeTotalTimerElement = (timerElement, nowMs = Date.now()) => {
    if (!timerElement) return;
    const storedElapsedMs = safeElapsedMs(timerElement.dataset.elapsedMs);
    const currentQuestionSubmitted = timerElement.dataset.currentQuestionSubmitted === "true";
    const startedAtMs = Number(timerElement.dataset.startedAtMs || nowMs);
    const elapsedMs = currentQuestionSubmitted ? storedElapsedMs : storedElapsedMs + cb.stat.max([0, nowMs - startedAtMs]);
    setTimerContent(timerElement, "Total time elapsed", formatDurationMs(elapsedMs));
    timerElement.className = "session-timer-text";
};

const getStoredSessionElapsedMs = (activeSession) => Object.values(activeSession.questionStateById).reduce((sum, item) => sum + safeElapsedMs(item.elapsedMs), 0);

const getSubmittedChoiceId = (questionState) => questionState?.submittedChoiceId ?? (questionState?.submitted ? questionState.selectedChoiceId : null);

const hasPendingSubmission = (questionState) => {
    if (!questionState?.selectedChoiceId) return false;
    if (!questionState.submitted) return true;
    return questionState.selectedChoiceId !== getSubmittedChoiceId(questionState) || (questionState.confidence ?? null) !== (questionState.submittedConfidence ?? null);
};

const getPracticeRecords = (activeSession) => activeSession.generatedSession.questions.map((question, index) => ({
    question,
    index,
    state: activeSession.questionStateById[question.id]
}));

const getPracticeCounts = (activeSession) => {
    const records = getPracticeRecords(activeSession);
    const submitted = records.filter((record) => record.state?.submitted).length;
    const flagged = records.filter((record) => record.state?.flagged).length;
    const pending = records.filter((record) => hasPendingSubmission(record.state)).length;
    return {
        total: records.length,
        submitted,
        incomplete: records.length - submitted,
        flagged,
        pending
    };
};

const getQuestionStatusText = (questionState) => {
    if (questionState?.submitted) {
        const submittedChoiceId = getSubmittedChoiceId(questionState);
        if (questionState.selectedChoiceId && questionState.selectedChoiceId !== submittedChoiceId) return `Submitted ${submittedChoiceId}; draft ${questionState.selectedChoiceId}`;
        if ((questionState.confidence ?? null) !== (questionState.submittedConfidence ?? null)) return `Submitted ${submittedChoiceId}; confidence changed`;
        return `Submitted ${submittedChoiceId}`;
    }
    if (questionState?.selectedChoiceId) return `Draft ${questionState.selectedChoiceId}`;
    return "Incomplete";
};

const getQuestionStatusClass = (questionState) => {
    if (questionState?.submitted) return "is-submitted";
    if (questionState?.selectedChoiceId) return "is-draft";
    return "is-incomplete";
};

const makePill = (text, className = "") => {
    const pill = document.createElement("span");
    pill.className = `practice-status-pill ${className}`.trim();
    pill.textContent = text;
    return pill;
};

const makePanelTop = ({ title, headingId, closeLabel, onClose }) => {
    const top = document.createElement("div");
    top.className = "generation-pipeline-top";
    const heading = document.createElement("h2");
    heading.id = headingId;
    heading.textContent = title;
    const close = document.createElement("button");
    close.type = "button";
    close.className = "btn btn-icon generation-pipeline-close";
    close.setAttribute("aria-label", closeLabel);
    close.append(icon("close"));
    close.addEventListener("click", onClose);
    top.append(heading, close);
    return top;
};

const makeNavigationFilterButton = (label, filterId, currentFilter, actions) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    const selected = filterId === currentFilter;
    if (selected) button.classList.add("is-selected");
    button.setAttribute("aria-pressed", selected ? "true" : "false");
    button.addEventListener("click", () => actions.setNavigationFilter(filterId));
    return button;
};

const makeQuestionNavItem = (record, activeSession, actions) => {
    const { index, state } = record;
    const item = document.createElement("button");
    item.type = "button";
    item.className = "practice-question-nav-item";
    if (index === activeSession.currentQuestionIndex) {
        item.classList.add("is-current");
        item.setAttribute("aria-current", "step");
    }
    if (state?.submitted) item.classList.add("is-submitted");
    else item.classList.add("is-incomplete");
    if (state?.flagged) item.classList.add("is-flagged");
    item.addEventListener("click", () => actions.goToQuestion(index));
    const cell = document.createElement("span");
    cell.className = "practice-question-nav-cell";
    const hiddenLabel = document.createElement("span");
    hiddenLabel.className = "visually-hidden";
    hiddenLabel.textContent = "Question ";
    cell.append(hiddenLabel, document.createTextNode(String(index + 1)));
    const statuses = document.createElement("span");
    statuses.className = "practice-question-nav-statuses";
    statuses.append(makePill(getQuestionStatusText(state), getQuestionStatusClass(state)));
    if (state?.flagged) statuses.append(makePill("Flagged", "is-flagged"));
    item.append(cell, statuses);
    return item;
};

const makeQuestionNavList = (activeSession, actions, { filter = "all" } = {}) => {
    const list = document.createElement("div");
    list.className = "practice-question-nav-list";
    const records = getPracticeRecords(activeSession).filter((record) => {
        if (filter === "incomplete") return !record.state?.submitted;
        if (filter === "flagged") return Boolean(record.state?.flagged);
        return true;
    });
    if (!records.length) {
        const empty = document.createElement("p");
        empty.className = "practice-panel-empty";
        empty.textContent = "No questions match this view.";
        list.append(empty);
        return list;
    }
    records.forEach((record) => list.append(makeQuestionNavItem(record, activeSession, actions)));
    return list;
};

const makePanelLegend = () => {
    const legend = document.createElement("p");
    legend.className = "practice-panel-legend";
    legend.setAttribute("aria-hidden", "true");
    [["is-current", "Current"], ["is-submitted", "Submitted"], ["", "Incomplete"], ["is-flagged", "Flagged"]].forEach(([className, label]) => {
        const item = document.createElement("span");
        const swatch = document.createElement("i");
        swatch.className = `legend-cell ${className}`.trim();
        item.append(swatch, document.createTextNode(label));
        legend.append(item);
    });
    return legend;
};

const makePracticePanelStats = (counts) => {
    const stats = document.createElement("div");
    stats.className = "practice-panel-stats";
    [
        ["Total", counts.total],
        ["Submitted", counts.submitted],
        ["Incomplete", counts.incomplete],
        ["Flagged", counts.flagged]
    ].forEach(([label, value]) => {
        const item = document.createElement("article");
        item.className = "practice-panel-stat";
        const title = document.createElement("span");
        title.textContent = label;
        const text = document.createElement("strong");
        text.textContent = String(value);
        item.append(title, text);
        stats.append(item);
    });
    return stats;
};

const makePanelOverlay = (actions) => {
    const overlay = document.createElement("section");
    overlay.className = "generation-pipeline-overlay practice-panel-overlay";
    overlay.setAttribute("role", "presentation");
    overlay.addEventListener("click", (event) => { if (event.target === overlay) actions.closePracticePanel(); });
    return overlay;
};

const makeNavigationPanel = (activeSession, actions) => {
    if (!activeSession.navigationOpen) return null;
    const counts = getPracticeCounts(activeSession);
    const filter = activeSession.navigationFilter ?? "all";
    const overlay = makePanelOverlay(actions);
    const panel = document.createElement("section");
    panel.className = "generation-pipeline-panel practice-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "practice-navigation-heading");
    panel.addEventListener("click", (event) => event.stopPropagation());
    const instructions = document.createElement("p");
    instructions.className = "practice-panel-instructions";
    instructions.textContent = "Jump to any question, review incomplete questions, or return to flagged questions.";
    const filters = document.createElement("div");
    filters.className = "segment practice-panel-filters";
    filters.append(
        makeNavigationFilterButton("All", "all", filter, actions),
        makeNavigationFilterButton("Incomplete", "incomplete", filter, actions),
        makeNavigationFilterButton("Flagged", "flagged", filter, actions)
    );
    panel.append(
        makePanelTop({ title: "Navigation", headingId: "practice-navigation-heading", closeLabel: "Close navigation", onClose: () => actions.closePracticePanel() }),
        instructions,
        makePracticePanelStats(counts),
        filters,
        makeQuestionNavList(activeSession, actions, { filter }),
        makePanelLegend()
    );
    overlay.append(panel);
    return overlay;
};

const makeFinalReviewPanel = (activeSession, actions) => {
    if (!activeSession.finalReviewOpen) return null;
    const counts = getPracticeCounts(activeSession);
    const overlay = makePanelOverlay(actions);
    const panel = document.createElement("section");
    panel.className = "generation-pipeline-panel practice-panel practice-review-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "practice-final-review-heading");
    panel.addEventListener("click", (event) => event.stopPropagation());
    const instructions = document.createElement("p");
    instructions.className = "practice-panel-instructions";
    instructions.textContent = "Review your submitted, incomplete, and flagged questions before ending this session.";
    const note = document.createElement("p");
    note.className = counts.incomplete || counts.pending ? "warning-note practice-panel-note" : "note practice-panel-note";
    if (counts.incomplete && counts.pending) note.textContent = "Incomplete questions and unsubmitted changes will not be saved as attempts or counted in analytics.";
    else if (counts.incomplete) note.textContent = "Incomplete questions will not be saved as attempts or counted in analytics.";
    else if (counts.pending) note.textContent = "Unsubmitted changes will not replace the last submitted answers.";
    else note.textContent = "All questions have submitted answers. You can still return to any flagged question before ending.";
    const row = document.createElement("div");
    row.className = "button-row practice-review-actions";
    const continueButton = document.createElement("button");
    continueButton.type = "button";
    continueButton.className = "btn btn-secondary";
    continueButton.textContent = "Continue practice";
    continueButton.addEventListener("click", () => actions.closePracticePanel());
    const endButton = document.createElement("button");
    endButton.type = "button";
    endButton.className = "btn btn-primary";
    endButton.textContent = "End session";
    endButton.addEventListener("click", () => actions.finishSession());
    row.append(continueButton, endButton);
    panel.append(makePanelTop({ title: "Review", headingId: "practice-final-review-heading", closeLabel: "Close review", onClose: () => actions.closePracticePanel() }), instructions, makePracticePanelStats(counts), note, makeQuestionNavList(activeSession, actions), row);
    overlay.append(panel);
    return overlay;
};

const appendChoiceExplanations = (panel, question) => {
    if (!question.choiceExplanations || typeof question.choiceExplanations !== "object") return;
    const list = document.createElement("ul");
    list.className = "choice-explanations";
    ["A", "B", "C", "D"].forEach((id) => {
        const item = document.createElement("li");
        const label = document.createElement("strong");
        label.textContent = id;
        const text = document.createElement("span");
        text.textContent = question.choiceExplanations[id] ?? "";
        item.append(label, text);
        list.append(item);
    });
    panel.append(list);
};

const makeKbd = (key) => {
    const kbd = document.createElement("kbd");
    kbd.textContent = key;
    return kbd;
};

const makeToolButton = ({ label, key, onClick, pressed = null, title = "" }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-tool";
    const text = document.createElement("span");
    text.textContent = label;
    const kbd = makeKbd(key);
    kbd.setAttribute("aria-hidden", "true");
    button.append(text, kbd);
    if (pressed !== null) button.setAttribute("aria-pressed", pressed ? "true" : "false");
    if (title) button.title = title;
    button.addEventListener("click", onClick);
    return button;
};

const makeShortcutLegend = (hasReachedReviewPoint, hasPeriodicTable) => {
    const hint = document.createElement("p");
    hint.className = "tiny practice-shortcuts";
    const lead = document.createElement("span");
    lead.textContent = "Shortcuts";
    hint.append(lead);
    const groups = [
        [["A", "B", "C", "D"], "select"],
        [["1-5"], "confidence"],
        [["Enter"], "submit"],
        [["←", "→"], "navigate"],
        hasReachedReviewPoint ? [["R"], "review"] : [["N"], "navigation"],
        [["F"], "flag"],
        [["H"], "highlight"],
        [["S"], "strikethrough"],
        ...(hasPeriodicTable ? [[["P"], "periodic table"]] : [])
    ];
    groups.forEach(([keys, action]) => {
        const group = document.createElement("span");
        keys.forEach((key) => group.append(makeKbd(key)));
        group.append(document.createTextNode(` ${action}`));
        hint.append(group);
    });
    const spoken = document.createElement("span");
    spoken.className = "visually-hidden";
    spoken.textContent = `Shortcuts: A/B/C/D select, 1/2/3/4/5 confidence, Enter submit, Left/Right navigate, ${hasReachedReviewPoint ? "R review" : "N navigation"}, F flag, H highlight, S strikethrough${hasPeriodicTable ? ", P periodic table" : ""}.`;
    Array.from(hint.children).forEach((child) => child.setAttribute("aria-hidden", "true"));
    hint.append(spoken);
    return hint;
};

const makeProgressText = (index, total, counts) => {
    const text = document.createElement("p");
    text.className = "tiny session-progress-text";
    const current = document.createElement("strong");
    current.textContent = String(index + 1);
    const separator = () => {
        const span = document.createElement("span");
        span.className = "session-sep";
        span.textContent = "|";
        return span;
    };
    text.append("Question ", current, ` of ${total} `, separator(), ` ${counts.submitted} submitted `, separator(), ` ${counts.incomplete} incomplete `, separator(), ` ${counts.flagged} flagged`);
    return text;
};

export const renderPracticeView = (state, actions, nowMs) => {
    const root = document.createElement("section");
    root.className = "practice-page";
    const activeSession = state.activeSession;
    if (!activeSession || activeSession.completedAt) {
        root.classList.remove("practice-page");
        const resumableInfo = getResumableInfo(state);
        if (resumableInfo) root.append(createResumeCard(resumableInfo, actions));
        const empty = document.createElement("section");
        empty.className = "empty-state practice-empty-state";
        const heading = document.createElement("h2");
        heading.textContent = "No active session";
        const text = document.createElement("p");
        text.textContent = "Generate a validated session or start from the question bank to begin practicing.";
        const row = document.createElement("div");
        row.className = "button-row";
        const button = document.createElement("button");
        button.className = "btn btn-primary";
        button.textContent = "Go to generator";
        button.addEventListener("click", () => actions.navigate("generator"));
        const bank = document.createElement("button");
        bank.className = "btn btn-secondary";
        bank.textContent = "Go to question bank";
        bank.addEventListener("click", () => actions.navigate("bank"));
        row.append(button, bank);
        empty.append(heading, text, row);
        root.append(empty);
        return root;
    }
    const questions = activeSession.generatedSession.questions;
    const counts = getPracticeCounts(activeSession);
    const index = activeSession.currentQuestionIndex;
    const question = questions[index];
    const questionState = activeSession.questionStateById[question.id];
    const hasReachedReviewPoint = activeSession.hasReachedFinalQuestion === true || (questions.length > 0 && index + 1 >= questions.length);
    const showFeedback = questionState.submitted && activeSession.config.reviewMode === "immediate";
    const passage = question.passageId ? activeSession.generatedSession.passages.find((item) => item.id === question.passageId) : null;
    const passageMetadataById = createPassageMetadataById(activeSession.generatedSession.passages ?? [], questions);
    const passageMetadata = passage ? passageMetadataById.get(passage.id) : null;
    const highlightRangesByTargetKey = activeSession.highlightRangesByTargetKey ?? {};
    const strikethroughRangesByTargetKey = activeSession.strikethroughRangesByTargetKey ?? {};
    const top = document.createElement("section");
    top.className = "session-top";
    top.setAttribute("aria-label", "Session status");
    const topRow = document.createElement("div");
    topRow.className = "session-top-row";
    const titleGroup = document.createElement("div");
    titleGroup.className = "session-title-group";
    const title = document.createElement("h2");
    title.textContent = activeSession.generatedSession.session.title;
    titleGroup.append(title, makeProgressText(index, questions.length, counts));
    const progress = createProgressBar(index + 1, questions.length, "Session progress");
    const startedAtMs = new Date(questionState.startedAt || Date.now()).getTime();
    const timingPaused = questionState.submitted;
    const totalTimer = document.createElement("p");
    totalTimer.id = "practice-total-timer";
    totalTimer.dataset.elapsedMs = String(getStoredSessionElapsedMs(activeSession));
    totalTimer.dataset.currentQuestionSubmitted = timingPaused ? "true" : "false";
    totalTimer.dataset.startedAtMs = String(startedAtMs);
    updatePracticeTotalTimerElement(totalTimer, nowMs);
    const timer = document.createElement("p");
    timer.id = "practice-live-timer";
    timer.dataset.timingMode = activeSession.config.timingMode;
    timer.dataset.submitted = timingPaused ? "true" : "false";
    timer.dataset.startedAtMs = String(startedAtMs);
    timer.dataset.elapsedMs = String(questionState.elapsedMs ?? 0);
    timer.dataset.maxMs = String((activeSession.config.secondsPerQuestion ?? DEFAULT_SECONDS_PER_QUESTION) * 1000);
    updatePracticeTimerElement(timer, nowMs);
    const actionRow = document.createElement("div");
    actionRow.className = "button-row session-top-actions";
    const flagButton = makeToolButton({ label: questionState.flagged ? "Unflag" : "Flag", key: "F", pressed: Boolean(questionState.flagged), onClick: () => actions.flagCurrentQuestion() });
    const highlightButton = makeToolButton({ label: "Highlight", key: "H", title: "Highlight selected passage, question, or answer text (H)", onClick: () => actions.toggleHighlightFromSelection() });
    const strikethroughButton = makeToolButton({ label: "Strikethrough", key: "S", title: "Strike through selected passage, question, or answer text (S)", onClick: () => actions.toggleStrikethroughFromSelection() });
    [highlightButton, strikethroughButton].forEach((button) => {
        button.addEventListener("pointerdown", (event) => event.preventDefault());
        button.addEventListener("mousedown", (event) => event.preventDefault());
    });
    const hasPeriodicTable = isPeriodicTableSession(activeSession);
    const periodicTableButton = hasPeriodicTable ? makeToolButton({ label: "Periodic table", key: "P", title: "Open the periodic table (P)", onClick: () => actions.togglePeriodicTable() }) : null;
    if (periodicTableButton) periodicTableButton.dataset.periodicTrigger = "";
    const navigationButton = makeToolButton({ label: "Navigation", key: "N", onClick: () => actions.openNavigationPanel() });
    const reviewButton = makeToolButton({ label: "Review", key: "R", title: "Open final review before ending.", onClick: () => actions.openFinalReviewPanel() });
    actionRow.append(flagButton, highlightButton, strikethroughButton, ...(periodicTableButton ? [periodicTableButton] : []), hasReachedReviewPoint ? reviewButton : navigationButton);
    const timerRow = document.createElement("div");
    timerRow.className = "session-timer-row";
    timerRow.append(totalTimer, timer);
    topRow.append(titleGroup, timerRow, actionRow);
    top.append(topRow, progress);
    root.append(top);
    const grid = document.createElement("section");
    grid.className = "session-grid";
    if (!passage) grid.classList.add("is-single");
    if (passage) grid.append(createPassageCard(passage, { ...(passageMetadata ?? {}), highlightRangesByTargetKey, strikethroughRangesByTargetKey }));
    const questionCard = document.createElement("article");
    questionCard.className = "question-card";
    questionCard.dataset.scrollKey = `practice-question:${question.id}`;
    questionCard.setAttribute("aria-labelledby", "practice-question-heading");
    const questionHeader = document.createElement("div");
    questionHeader.className = "question-header";
    const questionHeading = document.createElement("h3");
    questionHeading.id = "practice-question-heading";
    questionHeading.textContent = `Question ${index + 1}`;
    const statusRow = document.createElement("div");
    statusRow.className = "practice-status-row";
    statusRow.append(makePill(getQuestionStatusText(questionState), getQuestionStatusClass(questionState)));
    if (questionState.flagged) statusRow.append(makePill("Flagged", "is-flagged"));
    questionHeader.append(questionHeading, statusRow);
    const questionHighlightKey = getQuestionStemHighlightKey(question.id);
    const stem = createHighlightableText({
        tagName: "p",
        className: "question-stem",
        text: question.stem,
        targetKey: questionHighlightKey,
        scopeKey: getQuestionHighlightScopeKey(question.id),
        ranges: highlightRangesByTargetKey[questionHighlightKey],
        strikethroughRanges: strikethroughRangesByTargetKey[questionHighlightKey]
    });
    questionCard.append(questionHeader, stem);
    appendStimulusContent(questionCard, question, {
        surface: "question",
        ownerId: question.id,
        scopeKey: getQuestionHighlightScopeKey(question.id),
        highlightRangesByTargetKey,
        strikethroughRangesByTargetKey
    });
    const choiceList = document.createElement("div");
    choiceList.className = "choice-list";
    choiceList.setAttribute("role", "group");
    choiceList.setAttribute("aria-label", "Answer choices");
    const controlsLocked = questionState.submitted && activeSession.config.reviewMode === "immediate";
    question.choices.forEach((choice) => {
        choiceList.append(createChoiceCard(choice, {
            selectedId: questionState.selectedChoiceId,
            submitted: showFeedback,
            correctId: question.correctChoiceId,
            disabled: controlsLocked,
            onSelect: () => actions.selectChoice(choice.id),
            questionId: question.id,
            highlightRangesByTargetKey,
            strikethroughRangesByTargetKey
        }));
    });
    questionCard.append(choiceList);
    const confidence = document.createElement("fieldset");
    confidence.className = "practice-confidence";
    const confidenceLegend = document.createElement("legend");
    const optional = document.createElement("span");
    optional.className = "legend-optional";
    optional.textContent = "(optional)";
    confidenceLegend.append("Confidence ", optional);
    const confidenceSegment = document.createElement("div");
    confidenceSegment.className = "confidence-scale";
    for (let value = 1; value <= 5; value += 1) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = String(value);
        const selected = questionState.confidence === value;
        if (selected) button.classList.add("is-selected");
        button.setAttribute("aria-pressed", selected ? "true" : "false");
        button.disabled = controlsLocked;
        if (!controlsLocked) button.addEventListener("click", () => actions.setConfidence(value));
        confidenceSegment.append(button);
    }
    confidence.append(confidenceLegend, confidenceSegment);
    questionCard.append(confidence);
    const controls = document.createElement("div");
    controls.className = "question-actions practice-navigation-actions";
    const previous = document.createElement("button");
    previous.type = "button";
    previous.className = "btn btn-ghost";
    const previousLabel = document.createElement("span");
    previousLabel.className = "practice-nav-label";
    previousLabel.textContent = "Previous";
    previous.append(icon("arrow-left", { size: 14 }), previousLabel);
    previous.disabled = index === 0;
    previous.addEventListener("click", () => actions.previousQuestion());
    const primaryActions = document.createElement("div");
    primaryActions.className = "practice-primary-actions";
    const submit = document.createElement("button");
    submit.type = "button";
    submit.className = "btn btn-secondary";
    const canSubmit = !controlsLocked && hasPendingSubmission(questionState);
    submit.textContent = questionState.submitted ? canSubmit ? "Update submission" : "Submitted" : "Submit";
    submit.disabled = !canSubmit;
    submit.addEventListener("click", () => actions.submitAnswer());
    const next = document.createElement("button");
    next.type = "button";
    next.className = "btn btn-primary";
    const isLast = index + 1 === questions.length;
    const nextLabel = document.createElement("span");
    nextLabel.textContent = isLast ? "Review" : "Next";
    next.append(nextLabel);
    if (!isLast) next.append(icon("arrow-right", { size: 14 }));
    next.title = isLast ? "Open final review before ending." : "Next question";
    next.addEventListener("click", () => actions.nextQuestion());
    primaryActions.append(submit, next);
    controls.append(previous, primaryActions);
    questionCard.append(controls);
    questionCard.append(makeShortcutLegend(hasReachedReviewPoint, hasPeriodicTable));
    if (showFeedback) {
        const explanation = document.createElement("section");
        explanation.className = `explanation-panel ${questionState.isCorrect ? "is-correct" : "is-incorrect"}`;
        explanation.setAttribute("aria-label", "Explanation");
        const verdict = document.createElement("p");
        verdict.className = questionState.isCorrect ? "status success" : "status error";
        verdict.textContent = questionState.isCorrect ? "Correct." : `Incorrect. Correct answer: ${question.correctChoiceId}.`;
        const explanationText = document.createElement("p");
        explanationText.className = "explanation-text";
        explanationText.textContent = question.explanation;
        explanation.append(verdict, explanationText);
        appendChoiceExplanations(explanation, question);
        questionCard.append(explanation);
    }
    const disclaimer = document.createElement("p");
    disclaimer.className = "practice-ai-note";
    disclaimer.textContent = "AI-generated. Use for drilling and review. Verify uncertain explanations.";
    questionCard.append(disclaimer);
    grid.append(questionCard);
    root.append(grid);
    const navigationPanel = makeNavigationPanel(activeSession, actions);
    if (navigationPanel) root.append(navigationPanel);
    const finalReviewPanel = makeFinalReviewPanel(activeSession, actions);
    if (finalReviewPanel) root.append(finalReviewPanel);
    if (state.periodicTableOpen && hasPeriodicTable) root.append(renderPeriodicTableModal(actions));
    return root;
};
