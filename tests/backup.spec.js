import { expect, test } from "./fixtures.js";
import { gzipSync } from "node:zlib";

const createPayload = (suffix, exportedAt = "2026-08-23T12:34:56.789Z") => ({
    exportVersion: "1.0",
    exportedAt,
    app: "OpenMCAT",
    settings: {},
    sessions: [{ id: `session-${suffix}`, title: `Unicode — ${suffix}` }],
    attempts: [{ id: `attempt-${suffix}`, sessionId: `session-${suffix}`, answer: "Curly “quotes”" }]
});

test("backups round-trip through gzip", async ({ page }) => {
    await page.goto("/#/settings");
    const result = await page.evaluate(async (payload) => {
        const codec = await import("/src/storage/exportimport.js");
        const artifact = await codec.createBackupArtifact(payload, new Date("2026-08-23T12:34:56.789Z"));
        const bytes = new Uint8Array(await artifact.blob.arrayBuffer());
        const parsed = await codec.parseImportFile(new File([artifact.blob], artifact.fileName, { type: artifact.blob.type }));
        return { parsed, fileName: artifact.fileName, signature: Array.from(bytes.slice(0, 2)) };
    }, createPayload("round-trip"));
    expect(result.parsed).toEqual(createPayload("round-trip"));
    expect(result.fileName).toMatch(/^openmcat-data_.*\.json\.gz$/);
    expect(result.signature).toEqual([0x1f, 0x8b]);
});

test("restore and merge accept compressed and legacy JSON backups", async ({ page }) => {
    const compressed = JSON.stringify(createPayload("compressed", "2026-08-22T12:00:00.000Z"));
    const legacy = JSON.stringify(createPayload("legacy"));

    await page.goto("/#/settings");
    await page.locator("#restore-file").setInputFiles({ name: "compressed.json.gz", mimeType: "application/gzip", buffer: gzipSync(Buffer.from(compressed)) });
    await page.getByRole("button", { name: "Import data", exact: true }).first().click();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("dialog", { name: "Restore data" }).getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByText("Data imported.", { exact: true })).toBeVisible();

    await page.locator("#combine-files").setInputFiles([
        { name: "duplicate.json.gz", mimeType: "application/gzip", buffer: gzipSync(Buffer.from(compressed)) },
        { name: "legacy.json", mimeType: "application/json", buffer: Buffer.from(legacy) }
    ]);
    await page.getByRole("button", { name: "Import data", exact: true }).last().click();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("dialog", { name: "Merge data" }).getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByText(/Combined 2 backups and added 2 new records\./)).toBeVisible();

    const data = await page.evaluate(async () => (await import("/src/storage/db.js")).getAllData());
    expect(data.sessions.map((session) => session.id).sort()).toEqual(["session-compressed", "session-legacy"]);
    expect(data.attempts.map((attempt) => attempt.id).sort()).toEqual(["attempt-compressed", "attempt-legacy"]);
});
