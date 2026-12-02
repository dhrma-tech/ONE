import { db } from "@/data/db";
import { repo } from "@/data/repo";
import { exportAll, importAll, validateExport } from "./dataio";

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe("JSON export / import", () => {
  it("round-trips into an empty database and queues the rows for sync", async () => {
    const t = await repo.insert("tasks", { section: "career", title: "Block 1" });
    await repo.insert("water_logs", { date: "2026-12-01", ml: 500 });
    const file = JSON.parse(JSON.stringify(await exportAll()));

    await db.delete();
    await db.open();
    expect(await db.t("tasks").count()).toBe(0);

    expect(await importAll(file)).toBe(2);
    expect((await db.t("tasks").get(t.id))?.title).toBe("Block 1");
    expect(await db.t("water_logs").count()).toBe(1);
    expect(await db.outbox.count()).toBeGreaterThanOrEqual(2);
  });

  it("merges: a newer local row is not overwritten by an older export", async () => {
    const t = await repo.insert("tasks", { section: "mind", title: "old" });
    const file = JSON.parse(JSON.stringify(await exportAll()));
    await new Promise((r) => setTimeout(r, 5));
    await repo.patch("tasks", t.id, { title: "new" });

    expect(await importAll(file)).toBe(0);
    expect((await db.t("tasks").get(t.id))?.title).toBe("new");
  });

  it("rejects files that are not ONE exports", () => {
    expect(() => validateExport({})).toThrow(/Not a ONE export/);
    expect(() => validateExport({ app: "one", v: 1, tables: { nope: [] } })).toThrow(/Unknown table/);
    expect(() => validateExport({ app: "one", v: 1, tables: { tasks: [{ title: "no id" }] } })).toThrow(/Bad rows/);
  });
});
