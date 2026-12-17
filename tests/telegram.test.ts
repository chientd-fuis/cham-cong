import { test } from "node:test";
import assert from "node:assert/strict";
import { sendPhotosToTelegram } from "../src/lib/telegram";

test("gửi 1 ảnh → sendPhoto kèm caption", async () => {
  process.env.TELEGRAM_BOT_TOKEN = "123:ABC";
  const calls: { url: string; body: FormData }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: init.body as FormData });
    return new Response(JSON.stringify({ ok: true, result: { message_id: 7 } }));
  }) as typeof fetch;
  const ids = await sendPhotosToTelegram("-1001", [Buffer.from([1, 2, 3])], "CHỐT CA");
  assert.deepEqual(ids, [7]);
  assert.match(calls[0].url, /bot123:ABC\/sendPhoto$/);
  assert.equal(calls[0].body.get("chat_id"), "-1001");
  assert.equal(calls[0].body.get("caption"), "CHỐT CA");
});

test("gửi nhiều ảnh → sendMediaGroup, caption ở ảnh đầu", async () => {
  const calls: { url: string; body: FormData }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: init.body as FormData });
    return new Response(JSON.stringify({ ok: true, result: [{ message_id: 1 }, { message_id: 2 }, { message_id: 3 }] }));
  }) as typeof fetch;
  const ids = await sendPhotosToTelegram("-1001", [Buffer.from([1]), Buffer.from([2]), Buffer.from([3])], "cap");
  assert.deepEqual(ids, [1, 2, 3]);
  assert.match(calls[0].url, /sendMediaGroup$/);
  const media = JSON.parse(String(calls[0].body.get("media")));
  assert.equal(media.length, 3);
  assert.equal(media[0].caption, "cap");
  assert.equal(media[1].caption, undefined);
  assert.ok(calls[0].body.get("p2"));
});

test("Telegram báo lỗi → ném lỗi có mô tả", async () => {
  globalThis.fetch = (async () => new Response(JSON.stringify({ ok: false, description: "Bad Request: chat not found" }))) as unknown as typeof fetch;
  await assert.rejects(sendPhotosToTelegram("-1", [Buffer.from([1])], "x"), /chat not found/);
});

test("thông báo chấm công: check-in muộn, check-out sớm", async () => {
  const { formatAttendanceCaption } = await import("../src/lib/attendance-notify");
  const tz = "Asia/Ho_Chi_Minh";
  const at = (hh: number, mm: number) => new Date(Date.UTC(2026, 10, 7, hh - 7, mm));
  const cin = formatAttendanceCaption({
    action: "CHECK_IN", storeName: "DH Văn Phú", employeeName: "Tuấn Anh", tz, workDate: "2026-11-07",
    checkInAt: at(8, 12), shiftLabel: "S 08:00–13:00", lateMinutes: 12,
  });
  assert.equal(cin, "✅ CHECK-IN\n🏪 Cơ sở: Văn Phú\n👤 Nhân viên: Tuấn Anh\n📅 Ngày: 07/11 (Thứ 7)\n🕐 Vào: 08:12\n⏰ Ca: S 08:00–13:00\n⚠️ Đi muộn 12'");
  const cout = formatAttendanceCaption({
    action: "CHECK_OUT", storeName: "DH Văn Phú", employeeName: "Tuấn Anh", tz, workDate: "2026-11-07",
    checkInAt: at(8, 12), checkOutAt: at(12, 50), roundedHours: 4.5, earlyMinutes: 10, outOfShift: false,
  });
  assert.match(cout, /🕐 Vào: 08:12 · Ra: 12:50 · 4,5h công/);
  assert.match(cout, /⚠️ Về sớm 10'/);
});
