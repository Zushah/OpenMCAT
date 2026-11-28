import { cb, getDateKey } from "../utils.js";

const DAYS_PER_WEEK = 7;
const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const answeredAtMs = (attempt) => {
    const value = attempt?.answeredAt;
    if (value === null || value === undefined || value === "") return NaN;
    return new Date(value).getTime();
};

export const countAnsweredByDay = (attempts = []) => {
    const counts = new Map();
    (attempts ?? []).forEach((attempt) => {
        if (!attempt?.selectedChoiceId) return;
        const key = getDateKey(answeredAtMs(attempt));
        if (key === "unknown") return;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    return counts;
};

const getLevelThresholds = (counts) => {
    const active = counts.filter((count) => count > 0);
    if (!active.length || cb.stat.min(active) === cb.stat.max(active)) return [];
    return [cb.stat.quartile(active, "Q1"), cb.stat.quartile(active, "Q2"), cb.stat.quartile(active, "Q3")];
};

const getLevel = (count, thresholds) => {
    if (count <= 0) return 0;
    if (!thresholds.length) return 4;
    if (count <= thresholds[0]) return 1;
    if (count <= thresholds[1]) return 2;
    if (count <= thresholds[2]) return 3;
    return 4;
};

const formatDayLabel = (date, count) => {
    const dateText = date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    if (count <= 0) return `No questions on ${dateText}`;
    return `${count} ${count === 1 ? "question" : "questions"} on ${dateText}`;
};

const safeNow = (now) => {
    const ms = now instanceof Date ? now.getTime() : Number(now);
    return Number.isFinite(ms) ? ms : Date.now();
};

export const buildActivityCalendar = (attempts = [], { year = null, now = Date.now() } = {}) => {
    const counts = countAnsweredByDay(attempts);
    const years = Array.from(new Set(Array.from(counts.keys(), (key) => Number(key.slice(0, 4))))).sort((a, b) => b - a);
    if (!years.length) return { years, year: null, weeks: [], levels: [], monthLabels: [] };
    const selectedYear = years.includes(Number(year)) ? Number(year) : years[0];
    const todayKey = getDateKey(safeNow(now));
    const firstWeekday = new Date(selectedYear, 0, 1).getDay();
    const days = [];
    for (let date = new Date(selectedYear, 0, 1), index = 0; date.getFullYear() === selectedYear; index++, date = new Date(selectedYear, 0, index + 1)) {
        const key = getDateKey(date.getTime());
        const isFuture = key > todayKey;
        days.push({ key, date, month: date.getMonth(), dayOfMonth: date.getDate(), weekday: date.getDay(), column: Math.floor((index + firstWeekday) / DAYS_PER_WEEK), count: isFuture ? 0 : counts.get(key) ?? 0, isFuture, isToday: key === todayKey });
    }
    const levels = getLevelThresholds(days.map((day) => day.count));
    const weeks = Array.from({ length: days[days.length - 1].column + 1 }, () => Array(DAYS_PER_WEEK).fill(null));
    const monthLabels = [];
    days.forEach((day) => {
        const { date, ...rest } = day;
        weeks[day.column][day.weekday] = { ...rest, level: day.isFuture ? null : getLevel(day.count, levels), label: day.isFuture ? null : formatDayLabel(date, day.count) };
        if (day.dayOfMonth === 1) monthLabels.push({ month: day.month, label: MONTH_LABELS[day.month], column: day.column });
    });
    return { years, year: selectedYear, weeks, levels, monthLabels };
};
