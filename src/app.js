import { DEFAULT_QUESTION_BANK_COUNT, QUESTION_BANKS } from "./data/bank/catalog.js";
import { loadGeneratorOptions } from "./storage/generator.js";
import { loadSettings } from "./storage/settings.js";

export const DEFAULT_DASHBOARD_FILTERS = { range: "all", sectionId: "all", timingMode: "all", reviewMode: "all", minAttempts: 3 };
export const DEFAULT_DASHBOARD_PAGES = { topicWeakness: 0, skillPerformance: 0, heatmap: 0, mistakeTopics: 0, mistakeSkills: 0, weakPairs: 0, recentMisses: 0, recentSessions: 0, modelUsageLegend: 0, topicRetention: 0 };
export const DEFAULT_QUESTION_BANK_COUNTS = Object.fromEntries(QUESTION_BANKS.map((bank) => [bank.sectionId, bank.defaultQuestionCount ?? DEFAULT_QUESTION_BANK_COUNT]));

const storedGeneratorOptions = loadGeneratorOptions();

export const state = {
    route: "landing",
    theme: "system",
    storageError: null,
    backupSharingSupported: false,
    storagePersistence: {
        status: "checking",
        persisted: false,
        canRequest: false,
        requesting: false
    },
    settings: loadSettings(),
    currentConfig: storedGeneratorOptions.config,
    generatorTopicIdsBySection: storedGeneratorOptions.topicIdsBySection,
    generation: {
        status: "idle", // idle | compiling | manual | validating | ready | error
        rawText: "",
        parsedSession: null,
        error: null,
        repairPrompt: null,
        warnings: [],
        compiledPrompt: null,
        showRawResponse: false,
        configSnapshot: null,
        providerMeta: null,
        pipelineOpen: false,
        manualInput: ""
    },
    activeSession: null,
    activeAttempt: null,
    analytics: null,
    settingsDataConfirmation: null,
    walkthrough: null,
    periodicTableOpen: false,
    shortcutsOpen: false,
    dashboard: {
        filters: { ...DEFAULT_DASHBOARD_FILTERS },
        pages: { ...DEFAULT_DASHBOARD_PAGES },
        aiAnalysisOpen: false,
        backupReminderOpen: false,
        modelCorrection: null,
        activityYear: null
    },
    questionBank: {
        loading: false,
        entries: {},
        selectedCounts: { ...DEFAULT_QUESTION_BANK_COUNTS },
        error: null
    }
};

export const patchState = (patch) => { Object.assign(state, patch); };

export const patchGeneration = (patch) => { state.generation = { ...state.generation, ...patch }; };

export const resetGenerationState = () => {
    state.generation = {
        status: "idle",
        rawText: "",
        parsedSession: null,
        error: null,
        repairPrompt: null,
        warnings: [],
        compiledPrompt: null,
        showRawResponse: false,
        configSnapshot: null,
        providerMeta: null,
        pipelineOpen: false,
        manualInput: ""
    };
};
