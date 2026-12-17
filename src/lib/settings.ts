import { DEFAULT_TZ } from "./time";
import { connectDB } from "./db";
import { Settings, Store } from "./models";

export const DEFAULT_STORES = [{ code: "DH-01", name: "Durian House" }];

let seeded = false;

/** Đảm bảo có document Settings + 1 cơ sở mặc định (spec 1.2). */
export async function ensureSeed() {
  if (seeded) return;
  await connectDB();
  await Settings.updateOne({ key: "main" }, { $setOnInsert: { key: "main" } }, { upsert: true });
  if ((await Store.estimatedDocumentCount()) === 0) {
    await Store.insertMany(DEFAULT_STORES.map((s) => ({ ...s, timezone: DEFAULT_TZ })));
  }
  seeded = true;
}

export async function getSettings() {
  await ensureSeed();
  const s = await Settings.findOne({ key: "main" }).lean();
  if (!s) throw new Error("Không tìm thấy Settings");
  return s;
}
