export const DEFAULT_CONFIG = {
    sectionId: "bb",
    topicIds: ["bb_amino_acids"],
    skillIds: ["sirs_1", "sirs_2"],
    difficulty: "medium",
    questionFormat: "discrete",
    questionCount: 5,
    timingMode: "untimed",
    secondsPerQuestion: null,
    reviewMode: "immediate",
    customInstructions: ""
};

export const CUSTOM_INSTRUCTIONS_MAX_LENGTH = 500;

export const QUESTION_COUNT_LIMITS = {
    min: 1,
    max: 59
};

export const DEFAULT_SECONDS_PER_QUESTION = 95;

export const SECONDS_PER_QUESTION_LIMITS = { min: 30, max: 240 };

export const DEFAULT_SETTINGS = {
    theme: "system",
    backupReminderSnoozedTiming: "daily",
    backupReminderCompletedTiming: "weekly"
};

export const REVIEW_MODES = [
    { id: "immediate", label: "Review immediately" },
    { id: "later", label: "Review later" }
];

export const TIMING_MODES = [
    { id: "untimed", label: "Untimed" },
    { id: "timed", label: "Timed" }
];
