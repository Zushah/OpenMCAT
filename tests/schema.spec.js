import { expect, test } from "./fixtures.js";
import { SAMPLE_SESSION } from "../src/data/samples.js";
import { DEFAULT_CONFIG } from "../src/data/defaults.js";
import { compilePracticePrompt } from "../src/prompts/compiler.js";
import { buildRepairPrompt } from "../src/prompts/repair.js";
import { PRACTICE_SCHEMA_SUMMARY, PRACTICE_SCHEMA_VERSION, SUPPORTED_PRACTICE_SCHEMA_VERSIONS } from "../src/schema/practice.js";
import { validatePracticeSession } from "../src/schema/validators.js";

test("the sample session validates and schema versions 1.0 and 1.1 are still accepted", () => {
    expect(PRACTICE_SCHEMA_VERSION).toBe("1.2");
    expect(SUPPORTED_PRACTICE_SCHEMA_VERSIONS).toEqual(["1.0", "1.1", "1.2"]);
    for (const schemaVersion of SUPPORTED_PRACTICE_SCHEMA_VERSIONS) {
        const session = { ...structuredClone(SAMPLE_SESSION), schemaVersion };
        expect(validatePracticeSession(session).valid, schemaVersion).toBe(true);
    }
});

test("invalid sessions fail with precise paths and targeted repair prompts", () => {
    const session = structuredClone(SAMPLE_SESSION);
    delete session.schemaVersion;
    session.questions = session.questions.slice(0, -1);
    session.questions[0].tables = "not-an-array";
    const validation = validatePracticeSession(session, { requestedCount: 5 });
    expect(validation.valid).toBe(false);
    expect(validation.errors).toContain("schemaVersion is required.");
    expect(validation.errors).toContain("questions[0].tables must be an array if provided.");
    expect(validation.errors).toContain("Question count mismatch. Expected 5, received 4.");

    const repair = buildRepairPrompt(validation.errors);
    expect(repair).toContain('Add the top-level field "schemaVersion" with the value "1.2".');
    expect(repair).toContain("questions[0].tables to an array of valid table objects");
    expect(repair).toContain("Return exactly 5 questions instead of 4.");
    expect(repair).toContain("complete corrected response as exactly one single-line JSON object");
});

test("compiled prompts include the schema and the selected options", () => {
    const config = { ...DEFAULT_CONFIG, sectionId: "cp", topicIds: ["cp_force"], skillIds: ["sirs_3"], difficulty: "hard", questionFormat: "passage", questionCount: 12, timingMode: "timed", secondsPerQuestion: 110, reviewMode: "later" };
    const { system, user } = compilePracticePrompt(config);
    expect(user).toContain("Generate a practice session with the following settings:");
    expect(user).toContain(PRACTICE_SCHEMA_SUMMARY);
    for (const line of ["Topics: Force (cp_force)", "Difficulty: hard", "Question format: passage", "Question count: 12", "Timing mode: timed", "Seconds per question: 110", "Review mode: later"]) expect(user).toContain(line);
    expect(user).toMatch(/Skills: .+ \(sirs_3\)/);
    expect(system).toContain("Do not add any stimulus merely because the schema permits it.");
});
