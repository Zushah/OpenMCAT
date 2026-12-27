import { SECTIONS, TOPICS, getSkillsForSection } from "../data/taxonomy.js";
import { DEFAULT_SECONDS_PER_QUESTION, SECONDS_PER_QUESTION_LIMITS } from "../data/defaults.js";
import { countAnsweredByDay } from "./activity.js";
import { normalizeAnsweredAttempts } from "./metrics.js";
import { buildDayStartRetention } from "./retention.js";
import { cb, getDateKey, isQuestionBankSession, localDayStart, smoothed } from "../utils.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY_DAYS = 30;
const DEFAULT_PLAN_SIZE = 25;
const MIN_PLAN_SIZE = 25;
const MAX_PLAN_SIZE = 59;
const PLAN_SIZE_STEP = 5;
const WEAK_MIN_ATTEMPTS = 3;
const WEAK_ABILITY_THRESHOLD = 0.6;
const RECENT_WINDOW_SIZE = 10;
const CATEGORY_ORDER = ["weak", "refresh", "new"];
const CATEGORY_SHARES = { weak: 0.4, refresh: 0.4, new: 0.2 };
export const CATEGORY_LABELS = { weak: "Weak", refresh: "Refresh", new: "New" };
const TOP_CANDIDATE_COUNT = 6;
const MAX_TOPICS_PER_BLOCK = 3;
const MIN_BLOCK_QUESTIONS = 5;
const MAX_BLOCKS = 4;
const SPLIT_THRESHOLD = 20;
const DEFAULT_TIMING_MODE = "untimed";
const DEFAULT_REVIEW_MODE = "immediate";
const ESTIMATE_STEP_MINUTES = 5;

const topicIndex = new Map(TOPICS.map((topic, index) => [topic.id, index]));
const sectionIndex = new Map(SECTIONS.map((section, index) => [section.id, index]));
const topicsById = Object.fromEntries(TOPICS.map((topic) => [topic.id, topic]));

const toNowMs = (now) => {
    const ms = now instanceof Date ? now.getTime() : Number(now);
    return Number.isFinite(ms) ? ms : Date.now();
};

const median = (values) => values.length ? cb.stat.median(values) : null;

const buildRecentWindows = (history) => {
    const attemptsByTopic = new Map();
    history.forEach((attempt) => attempt.topicIds.forEach((topicId) => {
        if (!attemptsByTopic.has(topicId)) attemptsByTopic.set(topicId, []);
        attemptsByTopic.get(topicId).push(attempt);
    }));
    return Object.fromEntries(Array.from(attemptsByTopic, ([topicId, attempts]) => {
        const recent = attempts.slice(-RECENT_WINDOW_SIZE);
        const correct = recent.filter((attempt) => attempt.isCorrect).length;
        return [topicId, { attempts: recent.length, correct, smoothedAccuracy: smoothed(correct, recent.length) }];
    }));
};

const getPlanSize = (historyAttempts, todayStartMs) => {
    const counts = countAnsweredByDay(historyAttempts);
    const activeCounts = Array.from({ length: HISTORY_DAYS }, (_, index) => counts.get(getDateKey(localDayStart(todayStartMs, -(index + 1)))) ?? 0).filter((count) => count > 0);
    if (!activeCounts.length) return { size: DEFAULT_PLAN_SIZE, activeDays: 0 };
    return { size: cb.numb.constrain(cb.numb.roundTo(median(activeCounts), PLAN_SIZE_STEP), [MIN_PLAN_SIZE, MAX_PLAN_SIZE]), activeDays: activeCounts.length };
};

const allocateByShares = (total, categories) => {
    const shareTotal = categories.reduce((sum, category) => sum + CATEGORY_SHARES[category], 0);
    const exact = categories.map((category) => ({ category, value: total * CATEGORY_SHARES[category] / shareTotal }));
    const counts = Object.fromEntries(exact.map((entry) => [entry.category, Math.floor(entry.value)]));
    let remaining = total - Object.values(counts).reduce((sum, count) => sum + count, 0);
    exact.slice().sort((a, b) => (b.value - Math.floor(b.value)) - (a.value - Math.floor(a.value)) || CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category)).forEach((entry) => {
        if (remaining <= 0) return;
        counts[entry.category] += 1;
        remaining -= 1;
    });
    return counts;
};

const splitEvenly = (total, parts) => Array.from({ length: parts }, (_, index) => Math.floor(total / parts) + (index < total % parts ? 1 : 0));

const allocateCategories = (size, candidatesByCategory) => {
    let categories = CATEGORY_ORDER.filter((category) => candidatesByCategory[category].length);
    let counts = categories.length ? allocateByShares(size, categories) : {};
    while (categories.length > 1 && categories.some((category) => counts[category] < MIN_BLOCK_QUESTIONS)) {
        const dropped = categories.slice().sort((a, b) => counts[a] - counts[b] || CATEGORY_ORDER.indexOf(b) - CATEGORY_ORDER.indexOf(a))[0];
        categories = categories.filter((category) => category !== dropped);
        counts = allocateByShares(size, categories);
    }
    return Object.fromEntries(CATEGORY_ORDER.map((category) => [category, counts[category] ?? 0]));
};

const getSectionOrder = (category, candidates, coverageBySection) => {
    if (category === "new") return SECTIONS.map((section) => section.id).filter((sectionId) => candidates.some((topic) => topic.sectionId === sectionId)).sort((a, b) => coverageBySection[a] - coverageBySection[b] || sectionIndex.get(a) - sectionIndex.get(b));
    const top = candidates.slice(0, TOP_CANDIDATE_COUNT);
    const stats = new Map();
    top.forEach((topic, rank) => {
        if (!stats.has(topic.sectionId)) stats.set(topic.sectionId, { sectionId: topic.sectionId, count: 0, firstRank: rank });
        stats.get(topic.sectionId).count += 1;
    });
    const ordered = Array.from(stats.values()).sort((a, b) => b.count - a.count || a.firstRank - b.firstRank).map((entry) => entry.sectionId);
    candidates.forEach((topic) => { if (!ordered.includes(topic.sectionId)) ordered.push(topic.sectionId); });
    return ordered;
};

const getHabits = (sessions, windowStartMs, todayStartMs) => {
    const recent = sessions.filter((session) => !isQuestionBankSession(session)).map((session) => ({ session, createdAtMs: new Date(session?.createdAt ?? "").getTime() })).filter(({ session, createdAtMs }) => session?.config && createdAtMs >= windowStartMs && createdAtMs < todayStartMs);
    const combos = new Map();
    recent.forEach(({ session, createdAtMs }) => {
        const timingMode = session.config.timingMode === "timed" ? "timed" : "untimed";
        const reviewMode = session.config.reviewMode === "later" ? "later" : "immediate";
        const key = `${timingMode}|${reviewMode}`;
        if (!combos.has(key)) combos.set(key, { timingMode, reviewMode, count: 0, latestMs: 0 });
        const combo = combos.get(key);
        combo.count += 1;
        combo.latestMs = cb.stat.max([combo.latestMs, createdAtMs]);
    });
    const habit = Array.from(combos.values()).sort((a, b) => b.count - a.count || b.latestMs - a.latestMs)[0] ?? { timingMode: DEFAULT_TIMING_MODE, reviewMode: DEFAULT_REVIEW_MODE };
    const timedSeconds = recent.filter(({ session }) => session.config.timingMode === "timed").map(({ session }) => Number(session.config.secondsPerQuestion)).filter((seconds) => Number.isFinite(seconds) && seconds > 0);
    const secondsPerQuestion = habit.timingMode === "timed" ? cb.numb.constrain(Math.round(median(timedSeconds) ?? DEFAULT_SECONDS_PER_QUESTION), [SECONDS_PER_QUESTION_LIMITS.min, SECONDS_PER_QUESTION_LIMITS.max]) : null;
    return { timingMode: habit.timingMode, reviewMode: habit.reviewMode, secondsPerQuestion };
};

const formatEstimate = (minutes) => {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (!hours) return `about ${rest} min`;
    return rest ? `about ${hours} h ${rest} min` : `about ${hours} h`;
};

const countAnsweredByBlock = (blocks, attempts) => {
    const counts = blocks.map(() => 0);
    attempts.forEach((attempt) => {
        const index = blocks.findIndex((block) => block.sectionId === attempt.sectionId && block.topicIds.some((topicId) => attempt.topicIds.includes(topicId)));
        if (index >= 0) counts[index] += 1;
    });
    return counts;
};

const formatRange = (values) => {
    const low = cb.stat.min(values);
    const high = cb.stat.max(values);
    return low === high ? `${low}` : `${low}-${high}`;
};

const getReason = ({ category, topicIds }, { recentWindows, retention, todayStartMs }) => {
    if (category === "weak") {
        return `Recent accuracy ${formatRange(topicIds.map((topicId) => Math.round(recentWindows[topicId].correct / recentWindows[topicId].attempts * 100)))}%`;
    }
    if (category === "refresh") {
        const days = formatRange(topicIds.map((topicId) => Math.round((todayStartMs - localDayStart(retention[topicId].lastReviewedAtMs)) / DAY_MS)));
        return days === "1" ? "Last practiced yesterday" : `Last practiced ${days} days ago`;
    }
    return "Not practiced yet";
};

const makeConfig = (sectionId, topicIds, questionCount, habits) => ({
    sectionId,
    topicIds,
    skillIds: getSkillsForSection(sectionId).map((skill) => skill.id),
    difficulty: "medium",
    questionFormat: "mixed",
    questionCount,
    timingMode: habits.timingMode,
    secondsPerQuestion: habits.secondsPerQuestion,
    reviewMode: habits.reviewMode
});

const buildBlocks = ({ allocation, candidatesByCategory, coverageBySection, isNewUser }) => {
    const plans = [];
    if (isNewUser && allocation.new >= MIN_BLOCK_QUESTIONS * SECTIONS.length) {
        splitEvenly(allocation.new, SECTIONS.length).forEach((questionCount, index) => plans.push({ category: "new", sectionId: SECTIONS[index].id, questionCount }));
    } else {
        const active = CATEGORY_ORDER.filter((category) => allocation[category] > 0);
        active.forEach((category, position) => {
            const sections = getSectionOrder(category, candidatesByCategory[category], coverageBySection);
            const reservedForLater = active.length - position - 1;
            const canSplit = allocation[category] > SPLIT_THRESHOLD && sections.length > 1 && plans.length + 2 + reservedForLater <= MAX_BLOCKS;
            if (canSplit) splitEvenly(allocation[category], 2).forEach((questionCount, index) => plans.push({ category, sectionId: sections[index], questionCount }));
            else plans.push({ category, sectionId: sections[0], questionCount: allocation[category] });
        });
    }
    return plans.map((plan) => ({ ...plan, topicIds: candidatesByCategory[plan.category].filter((topic) => topic.sectionId === plan.sectionId).slice(0, MAX_TOPICS_PER_BLOCK).map((topic) => topic.id) }));
};

export const buildDailyPlan = ({ attempts = [], sessions = [], now = Date.now() } = {}) => {
    const nowMs = toNowMs(now);
    const tomorrowStartMs = localDayStart(nowMs, 1);
    const windowStartMs = localDayStart(nowMs, -HISTORY_DAYS);
    const safeSessions = (Array.isArray(sessions) ? sessions : []).filter(Boolean);
    const answered = normalizeAnsweredAttempts({ attempts: (Array.isArray(attempts) ? attempts : []).filter(Boolean), sessions: safeSessions });
    const { todayStartMs, retention } = buildDayStartRetention(answered, { now: nowMs });
    const history = answered.filter((attempt) => attempt.answeredAtMs < todayStartMs);
    const today = answered.filter((attempt) => attempt.answeredAtMs >= todayStartMs && attempt.answeredAtMs < tomorrowStartMs);
    const practiced = (topicId) => (retention[topicId]?.attempts ?? 0) > 0;
    const isNewUser = !TOPICS.some((topic) => practiced(topic.id));
    const coverageBySection = Object.fromEntries(SECTIONS.map((section) => {
        const topics = TOPICS.filter((topic) => topic.sectionId === section.id);
        return [section.id, topics.length ? topics.filter((topic) => practiced(topic.id)).length / topics.length : 0];
    }));
    const byTaxonomy = (a, b) => topicIndex.get(a.id) - topicIndex.get(b.id);
    const recentWindows = buildRecentWindows(history);
    const isWeak = (topicId) => (recentWindows[topicId]?.attempts ?? 0) >= WEAK_MIN_ATTEMPTS && recentWindows[topicId].smoothedAccuracy < WEAK_ABILITY_THRESHOLD;
    const candidatesByCategory = {
        weak: TOPICS.filter((topic) => isWeak(topic.id)).sort((a, b) => recentWindows[a.id].smoothedAccuracy - recentWindows[b.id].smoothedAccuracy || byTaxonomy(a, b)),
        refresh: TOPICS.filter((topic) => practiced(topic.id) && retention[topic.id].isDue && !isWeak(topic.id)).sort((a, b) => retention[a.id].retrievability - retention[b.id].retrievability || byTaxonomy(a, b)),
        new: TOPICS.filter((topic) => !practiced(topic.id)).sort((a, b) => coverageBySection[a.sectionId] - coverageBySection[b.sectionId] || sectionIndex.get(a.sectionId) - sectionIndex.get(b.sectionId) || byTaxonomy(a, b))
    };
    const { size, activeDays } = getPlanSize(history, todayStartMs);
    const allocation = allocateCategories(size, candidatesByCategory);
    const habits = getHabits(safeSessions, windowStartMs, todayStartMs);
    const plannedBlocks = buildBlocks({ allocation, candidatesByCategory, coverageBySection, isNewUser });
    const answeredByBlock = countAnsweredByBlock(plannedBlocks, today);
    const blocks = plannedBlocks.map((block, index) => ({
        id: `${block.category}_${index + 1}`,
        category: block.category,
        label: CATEGORY_LABELS[block.category],
        sectionId: block.sectionId,
        topicIds: block.topicIds,
        topicNames: block.topicIds.map((topicId) => topicsById[topicId]?.name ?? topicId),
        reason: getReason(block, { recentWindows, retention, todayStartMs }),
        questionCount: block.questionCount,
        answered: answeredByBlock[index],
        done: answeredByBlock[index] >= block.questionCount,
        config: makeConfig(block.sectionId, block.topicIds, block.questionCount, habits)
    }));
    const totalQuestions = blocks.reduce((sum, block) => sum + block.questionCount, 0);
    const recentElapsed = history.filter((attempt) => attempt.answeredAtMs >= windowStartMs && attempt.elapsedMs > 0).map((attempt) => attempt.elapsedMs / 1000);
    const secondsPerQuestion = median(recentElapsed) ?? DEFAULT_SECONDS_PER_QUESTION;
    const estimatedMinutes = cb.stat.max([ESTIMATE_STEP_MINUTES, cb.numb.roundTo(totalQuestions * secondsPerQuestion / 60, ESTIMATE_STEP_MINUTES)]);
    return {
        dateKey: getDateKey(todayStartMs),
        size,
        totalQuestions,
        answered: answeredByBlock.reduce((sum, count) => sum + count, 0),
        activeDays,
        isNewUser,
        allocation,
        habits,
        secondsPerQuestion,
        estimatedMinutes,
        estimateLabel: formatEstimate(estimatedMinutes),
        blocks
    };
};
