import { DEFAULT_SECONDS_PER_QUESTION } from "../data/defaults.js";
import { computeMastery } from "./mastery.js";
import { cb, safeNumber, getDateKey, localDayStart } from "../utils.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const PRIOR_ALPHA = 2;
const PRIOR_BETA = 2;
const GUESS_RATE = 0.25;
const MIN_STABILITY_DAYS = 1;
const MAX_STABILITY_DAYS = 365;
const FIRST_EVENT_PREDICTION = 0.5;
const FIRST_EVENT_STABILITY_DAYS = { good: 3, mid: 2, bad: 1 };
const DIFFICULTY_ADJUSTMENTS = { easy: 0.08, medium: 0, hard: -0.1 };
const MIN_EXPECTED_ACCURACY = 0.25;
const MAX_EXPECTED_ACCURACY = 0.98;
const GOOD_ACCURACY_FLOOR = 0.7;
const GOOD_PREDICTION_MARGIN = 0.05;
const BAD_PREDICTION_MARGIN = 0.1;
const BAD_ACCURACY_CEILING = 0.5;
const GOOD_STREAK_RATE = 0.12;
const GOOD_STREAK_EXPONENT = 1.25;
const MAX_GOOD_MULTIPLIER = 2.5;
const SPACING_BONUS = 0.3;
const SPACING_BONUS_MIN_STREAK = 2;
const BAD_STREAK_RATE = 0.12;
const BAD_STREAK_EXPONENT = 1.25;
const MIN_BAD_MULTIPLIER = 0.4;
const MID_MULTIPLIER = 0.97;
const EVENT_SIZE_DAMPING = 2;
const CONSISTENCY_FLOOR = 0.88;
const CONSISTENCY_FULL_STABILITY_DAYS = 64;
export const DUE_RETRIEVABILITY = 0.7;
const DEFAULT_TARGET_TIME_MS = DEFAULT_SECONDS_PER_QUESTION * 1000;

const clamp = (value, min, max) => cb.numb.constrain(value, [min, max]);

const smoothed = (correct, attempts) => (correct + PRIOR_ALPHA) / (attempts + PRIOR_ALPHA + PRIOR_BETA);

const retrievabilityAfter = (days, stability) => 2 ** (-cb.stat.max([0, days]) / stability);

const toNowMs = (now) => {
    const ms = now instanceof Date ? now.getTime() : Number(now);
    return Number.isFinite(ms) ? ms : Date.now();
};

const getAnsweredAtMs = (attempt) => {
    const ms = Number.isFinite(attempt.answeredAtMs) ? attempt.answeredAtMs : new Date(attempt.answeredAt ?? "").getTime();
    return Number.isFinite(ms) && ms > 0 ? ms : null;
};

const getTargetTimeMs = (attempt) => {
    if (Number.isFinite(attempt.targetTimeMs) && attempt.targetTimeMs > 0) return attempt.targetTimeMs;
    const seconds = safeNumber(attempt.secondsPerQuestion, 0);
    return seconds > 0 ? seconds * 1000 : DEFAULT_TARGET_TIME_MS;
};

const classifyEvent = (observed, predicted) => {
    if (observed >= cb.stat.max([GOOD_ACCURACY_FLOOR, predicted - GOOD_PREDICTION_MARGIN])) return "good";
    if (observed <= predicted - BAD_PREDICTION_MARGIN || observed < BAD_ACCURACY_CEILING) return "bad";
    return "mid";
};

const predictEvent = (event, ability, retrievability) => {
    const base = GUESS_RATE + ((ability - GUESS_RATE) * retrievability);
    const total = event.rows.reduce((sum, row) => sum + (clamp(base + (DIFFICULTY_ADJUSTMENTS[row.difficulty] ?? 0), MIN_EXPECTED_ACCURACY, MAX_EXPECTED_ACCURACY) * row.weight), 0);
    return total / event.weight;
};

const createTopicRecord = (topicId) => ({ topicId, attempts: 0, correct: 0, elapsedWeight: 0, elapsedTotal: 0, targetWeight: 0, targetTotal: 0, eventsByDay: new Map() });

const addAttempt = (record, attempt, weight) => {
    const isCorrect = Boolean(attempt.isCorrect);
    record.attempts += weight;
    record.correct += isCorrect ? weight : 0;
    const elapsedMs = Number(attempt.elapsedMs);
    if (Number.isFinite(elapsedMs)) {
        record.elapsedWeight += weight;
        record.elapsedTotal += cb.stat.max([0, elapsedMs]) * weight;
    }
    record.targetWeight += weight;
    record.targetTotal += getTargetTimeMs(attempt) * weight;
    const atMs = getAnsweredAtMs(attempt);
    if (atMs === null) return;
    const dayKey = getDateKey(atMs);
    if (!record.eventsByDay.has(dayKey)) record.eventsByDay.set(dayKey, { dayKey, atMs, weight: 0, correct: 0, rows: [] });
    const event = record.eventsByDay.get(dayKey);
    event.atMs = cb.stat.max([event.atMs, atMs]);
    event.weight += weight;
    event.correct += isCorrect ? weight : 0;
    event.rows.push({ difficulty: attempt.difficulty, weight });
};

const replayEvents = (events, { includeEvents = false } = {}) => {
    const state = { stability: null, goodStreak: 0, badStreak: 0, lastEventAtMs: null, correct: 0, attempts: 0, log: includeEvents ? [] : null };
    events.forEach((event) => {
        const observed = event.correct / event.weight;
        const ability = smoothed(state.correct, state.attempts);
        let predicted = FIRST_EVENT_PREDICTION;
        let retrievability = null;
        let multiplier = null;
        let outcome;
        if (state.stability === null) {
            outcome = classifyEvent(observed, predicted);
            state.stability = FIRST_EVENT_STABILITY_DAYS[outcome];
            state.goodStreak = outcome === "good" ? 1 : 0;
            state.badStreak = outcome === "bad" ? 1 : 0;
        } else {
            retrievability = retrievabilityAfter((event.atMs - state.lastEventAtMs) / DAY_MS, state.stability);
            predicted = predictEvent(event, ability, retrievability);
            outcome = classifyEvent(observed, predicted);
            if (outcome === "good") {
                state.goodStreak += 1;
                state.badStreak = 0;
                multiplier = cb.stat.min([MAX_GOOD_MULTIPLIER, 1 + (GOOD_STREAK_RATE * (state.goodStreak ** GOOD_STREAK_EXPONENT))]) * (state.goodStreak >= SPACING_BONUS_MIN_STREAK ? 1 + (SPACING_BONUS * (1 - retrievability)) : 1);
            } else if (outcome === "bad") {
                state.badStreak += 1;
                state.goodStreak = 0;
                multiplier = cb.stat.max([MIN_BAD_MULTIPLIER, 1 - (BAD_STREAK_RATE * (state.badStreak ** BAD_STREAK_EXPONENT))]);
            } else {
                state.goodStreak = 0;
                state.badStreak = 0;
                multiplier = MID_MULTIPLIER;
            }
            state.stability = clamp(state.stability * (multiplier ** (event.weight / (event.weight + EVENT_SIZE_DAMPING))), MIN_STABILITY_DAYS, MAX_STABILITY_DAYS);
        }
        state.lastEventAtMs = event.atMs;
        state.correct += event.correct;
        state.attempts += event.weight;
        if (state.log) state.log.push({ dayKey: event.dayKey, atMs: event.atMs, weight: event.weight, observed, ability, retrievability, predicted, outcome, multiplier, stability: state.stability, goodStreak: state.goodStreak, badStreak: state.badStreak });
    });
    return state;
};

const finalizeTopic = (record, nowMs, options) => {
    const events = Array.from(record.eventsByDay.values()).sort((a, b) => a.atMs - b.atMs);
    const replay = replayEvents(events, options);
    const ability = smoothed(record.correct, record.attempts);
    const hasEvents = replay.lastEventAtMs !== null;
    const stability = hasEvents ? replay.stability : MIN_STABILITY_DAYS;
    const daysSinceReview = hasEvents ? cb.stat.max([0, (nowMs - replay.lastEventAtMs) / DAY_MS]) : 0;
    const retrievability = retrievabilityAfter(daysSinceReview, stability);
    const predictedAccuracy = GUESS_RATE + ((ability - GUESS_RATE) * retrievability);
    const consistency = CONSISTENCY_FLOOR + ((1 - CONSISTENCY_FLOOR) * cb.stat.min([1, Math.log2(stability) / Math.log2(CONSISTENCY_FULL_STABILITY_DAYS)]));
    const averageElapsedMs = record.elapsedWeight ? record.elapsedTotal / record.elapsedWeight : 0;
    const targetTimeMs = record.targetWeight ? record.targetTotal / record.targetWeight : DEFAULT_TARGET_TIME_MS;
    const base = computeMastery({ correct: record.correct, attempts: record.attempts, averageTimeMs: averageElapsedMs, targetTimeMs, alpha: PRIOR_ALPHA, beta: PRIOR_BETA, accuracy: predictedAccuracy });
    const dueAtMs = hasEvents ? replay.lastEventAtMs + (stability * Math.log2(1 / DUE_RETRIEVABILITY) * DAY_MS) : null;
    return {
        topicId: record.topicId,
        attempts: record.attempts,
        correct: record.correct,
        smoothedAccuracy: ability,
        averageElapsedMs,
        targetTimeMs,
        reviewCount: events.length,
        stability,
        goodStreak: replay.goodStreak,
        badStreak: replay.badStreak,
        lastReviewedAtMs: replay.lastEventAtMs,
        daysSinceReview,
        retrievability,
        predictedAccuracy,
        consistency,
        mastery: clamp(cb.numb.roundTo(base.mastery * consistency, 0.01), 0, 100),
        dueAtMs,
        isDue: hasEvents && retrievability <= DUE_RETRIEVABILITY,
        ...(replay.log ? { events: replay.log } : {})
    };
};

export const buildTopicRetention = (attempts = [], { now = Date.now(), includeEvents = false } = {}) => {
    const nowMs = toNowMs(now);
    const records = new Map();
    (attempts ?? []).forEach((attempt) => {
        if (!attempt?.selectedChoiceId) return;
        const topicIds = Array.from(new Set((Array.isArray(attempt.topicIds) ? attempt.topicIds : []).filter((topicId) => typeof topicId === "string" && topicId)));
        topicIds.forEach((topicId) => {
            if (!records.has(topicId)) records.set(topicId, createTopicRecord(topicId));
            addAttempt(records.get(topicId), attempt, 1);
        });
    });
    return Object.fromEntries(Array.from(records.keys()).sort().map((topicId) => [topicId, finalizeTopic(records.get(topicId), nowMs, { includeEvents })]));
};

export const buildDayStartRetention = (answeredAttempts = [], { now = Date.now() } = {}) => {
    const todayStartMs = localDayStart(toNowMs(now));
    return { todayStartMs, retention: buildTopicRetention(answeredAttempts.filter((attempt) => attempt.answeredAtMs < todayStartMs), { now: todayStartMs }) };
};

export const sampleRetrievability = (topic, times = []) => {
    const events = Array.isArray(topic?.events) ? topic.events : [];
    let index = -1;
    return times.map((atMs) => {
        while (index + 1 < events.length && events[index + 1].atMs <= atMs) index += 1;
        return index < 0 ? null : retrievabilityAfter((atMs - events[index].atMs) / DAY_MS, events[index].stability);
    });
};

export const combineTopicMastery = (topics = []) => {
    const rows = topics.filter((topic) => topic && topic.attempts > 0);
    const weight = rows.reduce((sum, topic) => sum + topic.attempts, 0);
    return weight ? clamp(rows.reduce((sum, topic) => sum + (topic.mastery * topic.attempts), 0) / weight, 0, 100) : 0;
};
