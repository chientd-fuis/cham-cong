import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cron";
import { markMissingCheckouts } from "@/lib/attendance";
import { retryPendingPhotos } from "@/lib/drive";
import { autoPublishPayrolls, ensureDraftPayrolls } from "@/lib/payroll";
import { connectDB } from "@/lib/db";
import { ensureTtlIndexes, runAutoCleanup } from "@/lib/cleanup";
import { runAutoPenalties } from "@/lib/auto-penalty";
import { runProbation } from "@/lib/probation";
import { reportMissedCheckouts, runAutoCheckout } from "@/lib/auto-checkout";
import { logError } from "@/lib/error-log";
import { runScheduledRecalc } from "@/lib/hours-recalc-server";

// Gemini API không hỗ trợ Hong Kong (region mặc định hkg1) → chạy hàm này ở Singapore
export const preferredRegion = "sin1";
export const maxDuration = 60;

/** Hằng giờ: đánh dấu quên check-out, upload lại ảnh chờ, tạo bảng lương nháp, công bố nếu đã qua ngày 5. */
export async function GET(req: Request) {
  if (!isCronAuthorized(req)) return new NextResponse("Unauthorized", { status: 401 });
  await connectDB();
  // chốt công ca tối (cơ sở bật): ca tối quá 23:00 + 2 tiếng chưa check-out → ghi quên check-out (kèm báo Telegram) trước bước chung
  const autoCheckout = await runAutoCheckout().catch((e: Error) => ({ error: e.message }));
  const missing = await markMissingCheckouts();
  // lượt vừa bị đánh dấu ở bước chung cũng gộp vào tin "QUÊN CHECK-OUT" 01:00 (mỗi lượt báo 1 lần)
  const missedReported = await reportMissedCheckouts().catch((e: Error) => ({ error: e.message }));
  const penalties = await runAutoPenalties().catch((e: Error) => ({ error: e.message })); // phạt tự động: muộn / bỏ ca / quên chấm công
  const probation = await runProbation().catch((e: Error) => ({ error: e.message })); // hết tháng thử việc → chính thức 22k/h hoặc "cần xem xét"
  // Tính lại giờ công: 22:00 mỗi đêm / ngày 1 / lưới an toàn cho chế độ "ngay khi check-out" (theo Cài đặt)
  const hoursRecalc = await runScheduledRecalc().catch((e: Error) => ({ error: e.message }));
  const uploaded = await retryPendingPhotos();
  await ensureDraftPayrolls();
  const published = await autoPublishPayrolls(); // dự phòng nếu cron ngày 5 bị lỡ
  const ttl = await ensureTtlIndexes().catch((e: Error) => ({ error: e.message })); // log cũ tự xoá theo thời gian
  const cleanup = await runAutoCleanup().catch((e: Error) => ({ error: e.message })); // tự dọn rác mỗi tháng 1 lần (nếu bật)
  // bước nào lỗi → ghi Log lỗi hệ thống
  const steps = { autoCheckout, missedReported, penalties, probation, hoursRecalc, ttl, cleanup } as Record<string, unknown>;
  for (const [k, v] of Object.entries(steps)) {
    const err = v && typeof v === "object" && "error" in v ? (v as { error?: unknown }).error : null;
    if (typeof err === "string" && err) logError({ level: "error", source: "system", area: "Tự động hằng giờ (cron)", fn: k, message: err });
  }
  return NextResponse.json({ autoCheckout, missing, missedReported, penalties, probation, hoursRecalc, uploaded, published, ttl, cleanup });
}
