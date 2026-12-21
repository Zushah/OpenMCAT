import { QUESTION_BANK_PROVIDER_ID } from "./data/bank/catalog.js";
import { icon } from "./components/icons.js";

export const cb = globalThis.Chalkboard;

export const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export const isText = (value) => typeof value === "string" && value.trim().length > 0;

export const safeNumber = (value, fallback = 0) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
};

export const smoothed = (correct, attempts, alpha = 2, beta = 2) => (correct + alpha) / (attempts + alpha + beta);

export const getDateKey = (ms) => {
    if (!Number.isFinite(ms) || ms <= 0) return "unknown";
    const date = new Date(ms);
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
};

export const localDayStart = (ms, offsetDays = 0) => {
    const date = new Date(ms);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offsetDays).getTime();
};

export const pct = (value) => `${cb.numb.roundTo((value || 0) * 100, 0.1)}%`;

export const getQuestionFormat = () => "mixed";

export const isQuestionBankSession = (session) => session?.providerMeta?.source === QUESTION_BANK_PROVIDER_ID || session?.generatedSession?.bank?.source === QUESTION_BANK_PROVIDER_ID;

export const getQuestions = (sessionLike, { requireId = false } = {}) => {
    const questions = Array.isArray(sessionLike?.generatedSession?.questions) ? sessionLike.generatedSession.questions : [];
    return requireId ? questions.filter((question) => question && typeof question.id === "string") : questions;
};

export const validateRecords = (records, label, ErrorType = TypeError) => {
    if (!Array.isArray(records)) throw new ErrorType(`${label} must be an array.`);
    records.forEach((record, index) => {
        if (!isObject(record) || typeof record.id !== "string" || !record.id) throw new ErrorType(`${label} record ${index + 1} must be an object with a non-empty string id.`);
    });
    return records;
};

export const createElement = (tag, className = "", text = "") => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
};

export const appendText = (parent, tag, className, text) => {
    const element = createElement(tag, className, text);
    parent.append(element);
    return element;
};

export const createDialogClose = (label, onClick) => {
    const close = document.createElement("button");
    close.type = "button";
    close.className = "btn btn-icon generation-pipeline-close";
    close.setAttribute("aria-label", label);
    close.append(icon("close"));
    close.addEventListener("click", onClick);
    return close;
};
