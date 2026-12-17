"use server";
import { track } from "@/lib/error-log";
import { revalidatePath } from "next/cache";
import { Settings } from "@/lib/models";
import { assertOwner, assertAdmin } from "@/lib/guards";
import { adminActor } from "@/lib/admin-session";
import { audit } from "@/lib/audit";
import { connectDB } from "@/lib/db";
import { AI_FEATURES, AI_MODELS, AI_ROLES, getAiConfig, type AiConfig, aiRemaining } from "@/lib/ai";
import { errMsg, num, str, type FormState } from "./types";
import { geminiModels } from "@/lib/ocr";
import { geminiGenerate } from "@/lib/ocr";
import { askData, ASK_TOOL_LABEL, type AskPick } from "@/lib/ask-ai";
import type { AskCard, AskProposal, PersonChoice } from "@/lib/ask-actions";
import { setWage } from "./people";
import { createBonusPenalty, manualAttendance, savePayrollExtras } from "./ops";
import { PayrollItem } from "@/lib/models";
import { summarizeRules } from "@/lib/rules-summary";

/** Lưu Cài đặt AI: bật/tắt + giới hạn + model từng chức năng, ngân sách token, thời tiết. Chỉ Admin Tổng. */
async function saveAiSettings__(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const owner = await assertOwner();
    await connectDB();
    const before = await getAiConfig();
    const models = AI_MODELS.map((m) => m.key as string);
    const features = Object.fromEntries(
      AI_FEATURES.map((f) => {
        const model = str(fd.get(`model_${f.key}`));
        const roles = Object.fromEntries(AI_ROLES.map(({ key }) => [key, f.roles.includes(key) && fd.get(`role_${f.key}_${key}`) === "on"]));
        return [f.key, { enabled: fd.get(`on_${f.key}`) === "on", limit: Math.max(0, Math.round(num(fd.get(`limit_${f.key}`), f.limit))), model: models.includes(model) ? model : "", roles }];
      }),
    ) as AiConfig["features"];
    const next: Partial<AiConfig> = {
      enabled: fd.get("enabled") === "on",
      monthlyTokens: Math.max(0, Math.round(num(fd.get("monthlyTokens"), 3_000_000))),
      warnPct: Math.min(100, Math.max(1, Math.round(num(fd.get("warnPct"), 80)))),
      features,
      weather: { schedule: fd.get("wx_schedule") === "on", workSchedule: fd.get("wx_workSchedule") === "on" },
    };
    await Settings.updateOne({ key: "main" }, { $set: { "ai.enabled": next.enabled, "ai.monthlyTokens": next.monthlyTokens, "ai.warnPct": next.warnPct, "ai.features": next.features, "ai.weather": next.weather } });
    await audit(adminActor(owner), "ai.settings", { type: "Settings", id: "ai" }, { enabled: before.enabled, monthlyTokens: before.monthlyTokens }, next);
    revalidatePath("/admin/settings/ai");
    return { ok: true };
  } catch (e) {
    return errMsg(e);
  }
}

/** Nội dung Trợ lý cửa hàng. Chỉ Admin Tổng. */
async function saveAssistantContent__(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const owner = await assertOwner();
    await connectDB();
    const keys = ["rules", "storage", "attendance", "managers"] as const;
    const content = Object.fromEntries(keys.map((k) => [k, str(fd.get(k)).slice(0, 8000)]));
    const before = await getAiConfig();
    await Settings.updateOne({ key: "main" }, { $set: { "ai.assistant": content } });
    await audit(adminActor(owner), "ai.assistant", { type: "Settings", id: "ai" }, null, { sections: keys.filter((k) => content[k]).length });
    revalidatePath("/admin/settings/ai");
    // nội quy đầy đủ đổi → AI tóm tắt lại bản cho nhân viên
    const rules = (await getAiConfig()).assistant.rules;
    if (rules !== before.assistant.rules) {
      const err = await regenSummary(rules, `admin:${owner.accountId ?? "owner"}`);
      if (err) return { error: `Đã lưu nội dung trợ lý, nhưng AI chưa tóm tắt được nội quy: ${err}. Bấm “AI tóm tắt lại” hoặc sửa tay bản tóm tắt.` };
    }
    return { ok: true };
  } catch (e) {
    return errMsg(e);
  }
}

/* ===== Hỏi AI (admin) ===== */
async function askDataAction__(
  question: string,
  picked?: AskPick & { userId: string },
): Promise<{ answer?: string; source?: string; denied?: boolean; card?: AskCard; choices?: PersonChoice[]; pick?: AskPick; error?: string; left?: number }> {
  try {
    const admin = await assertAdmin();
    // picked: admin bấm chọn 1 nhân viên (id) hoặc 1 tháng (YYYY-MM) trong danh sách gợi ý → soạn lại (vẫn theo quyền của admin)
    const okPick = picked && (picked.kind === "month" ? /^\d{4}-\d{2}$/.test(String(picked.userId)) : /^[a-f\d]{24}$/i.test(String(picked.userId)));
    const r = await askData(admin, String(question ?? ""), okPick ? picked : undefined);
    const left = await aiRemaining("ask", `admin:${admin.accountId ?? "owner"}`);
    return {
      answer: r.answer,
      source: r.tool ? ASK_TOOL_LABEL[r.tool] : undefined,
      denied: r.denied,
      card: r.card,
      choices: r.choices,
      pick: r.pick,
      left: Number.isFinite(left.left) ? left.left : undefined,
    };
  } catch (e) {
    console.error("[ai] askDataAction", e);
    return { error: (e as Error).message || "AI đang bận, thử lại sau" };
  }
}

/** AI tóm tắt nội quy đầy đủ → lưu Settings.ai.rulesSummary. Trả về lỗi (chuỗi) nếu không được. */
async function regenSummary(rules: string, actor: string): Promise<string | null> {
  try {
    const summary = await summarizeRules(rules, actor);
    await Settings.updateOne({ key: "main" }, { $set: { "ai.rulesSummary": summary } });
    revalidatePath("/", "layout");
    revalidatePath("/admin/settings/ai");
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

/** Nút "AI tóm tắt lại" (từ nội quy đầy đủ đã lưu). Chỉ Admin Tổng. */
async function regenRulesSummary__(_: FormState): Promise<FormState> {
  try {
    const owner = await assertOwner();
    const err = await regenSummary((await getAiConfig()).assistant.rules, `admin:${owner.accountId ?? "owner"}`);
    if (err) return { error: err };
    await audit(adminActor(owner), "ai.rulesSummary.regen", { type: "Settings", id: "ai" }, null, null);
    return { ok: true };
  } catch (e) {
    return errMsg(e);
  }
}

/** Admin sửa tay bản tóm tắt (để trống = nhân viên xem bản đầy đủ). Chỉ Admin Tổng. */
async function saveRulesSummary__(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const owner = await assertOwner();
    await connectDB();
    const summary = str(fd.get("rulesSummary")).slice(0, 6000);
    await Settings.updateOne({ key: "main" }, { $set: { "ai.rulesSummary": summary } });
    await audit(adminActor(owner), "ai.rulesSummary.edit", { type: "Settings", id: "ai" }, null, { length: summary.length });
    revalidatePath("/", "layout");
    revalidatePath("/admin/settings/ai");
    return { ok: true };
  } catch (e) {
    return errMsg(e);
  }
}

/**
 * Admin bấm "Xác nhận" trên phiếu Hỏi AI → thực hiện bằng ĐÚNG server action của màn hình tương ứng
 * (cùng kiểm tra quyền, khoá bảng lương, nhật ký hoạt động). AI không tự ghi gì.
 */
async function executeAskProposal__(p: AskProposal): Promise<{ ok?: boolean; message?: string; error?: string }> {
  try {
    const admin = await assertAdmin();
    const fd = (o: Record<string, string | number>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries(o)) f.set(k, String(v));
      return f;
    };
    const done = (r: FormState, msg: string) => (r?.error ? { error: r.error } : { ok: true, message: msg });
    switch (p?.type) {
      case "set_wage":
        return done(await setWage(null, fd({ userId: p.userId, hourlyWage: p.hourlyWage, effectiveFrom: p.effectiveFrom })), `Đã đổi lương giờ của ${p.name}.`);
      case "bonus_penalty": {
        const errs: string[] = [];
        let n = 0;
        for (const u of (p.people ?? []).slice(0, 60)) {
          const r = await createBonusPenalty(null, fd({ userId: u.id, kind: p.kind, date: p.date, amountVnd: p.amount, content: p.content }));
          if (r?.error) errs.push(`${u.name}: ${r.error}`);
          else n++;
        }
        const label = p.kind === "BONUS" ? "thưởng" : "phạt";
        if (!n) return { error: errs.join(" · ") || "Không tạo được" };
        return { ok: true, message: `Đã tạo ${label} cho ${n}/${p.people.length} người.${errs.length ? ` Lỗi: ${errs.join(" · ")}` : ""}` };
      }
      case "payroll_extra": {
        // lấy số HIỆN TẠI lúc bấm xác nhận rồi cộng thêm (không dùng số cũ trên phiếu)
        const item = await PayrollItem.findById(p.itemId).lean();
        if (!item || String(item.userId) !== p.userId) return { error: "Không tìm thấy dòng lương – tính lại bảng lương rồi hỏi lại" };
        const allowance = item.allowance + (p.field === "allowance" ? p.amount : 0);
        const advance = item.advance + (p.field === "advance" ? p.amount : 0);
        const r = await savePayrollExtras(null, fd({ itemId: p.itemId, allowance, advance }));
        if (r?.error) return { error: r.error };
        // không lưu ghi chú "Trợ lý AI" vào dòng lương (admin thấy là rác; lịch sử đã có ở Hoạt động admin)
        return { ok: true, message: `Đã cộng ${p.amount.toLocaleString("vi-VN")} ₫ ${p.field === "advance" ? "tạm ứng" : "phụ cấp"} cho ${p.name}.` };
      }
      case "manual_attendance": {
        const r = await manualAttendance(null, fd({ userId: p.userId, date: p.date, inTime: p.inTime, outTime: p.outTime, reason: p.reason }));
        return done(r, `Đã chấm công hộ ${p.name}.`);
      }
      default:
        return { error: "Phiếu không hợp lệ" };
    }
  } catch (e) {
    console.error("[ai] executeAskProposal", e);
    return { error: (e as Error).message || "Lỗi hệ thống" };
  }
}

/** Hạn mức lượt miễn phí / ngày của từng model (Admin Tổng chép từ AI Studio → Rate limits). */
async function saveFreeLimits__(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const owner = await assertOwner();
    await connectDB();
    const models = [...new Set([...geminiModels(), ...AI_MODELS.map((m) => m.key).filter(Boolean)])];
    const freeRpd = Object.fromEntries(models.map((m) => [m, Math.max(0, Math.round(num(fd.get(`rpd_${m}`), 0)))]).filter(([, v]) => (v as number) > 0));
    await Settings.updateOne({ key: "main" }, { $set: { "ai.freeRpd": freeRpd } });
    await audit(adminActor(owner), "ai.settings", { type: "Settings", id: "ai.freeRpd" }, null, freeRpd);
    revalidatePath("/admin/settings/ai");
    return { ok: true };
  } catch (e) {
    return errMsg(e);
  }
}

/* ---- Log lỗi hệ thống (lib/error-log.ts): mọi lỗi của các thao tác trong file này ---- */
export async function saveAiSettings(...a: Parameters<typeof saveAiSettings__>) { return track("Admin › Cài đặt AI", "saveAiSettings", () => saveAiSettings__(...a)); }
export async function saveAssistantContent(...a: Parameters<typeof saveAssistantContent__>) { return track("Admin › Cài đặt AI", "saveAssistantContent", () => saveAssistantContent__(...a)); }
export async function askDataAction(...a: Parameters<typeof askDataAction__>) { return track("Admin › Cài đặt AI", "askDataAction", () => askDataAction__(...a)); }
export async function regenRulesSummary(...a: Parameters<typeof regenRulesSummary__>) { return track("Admin › Cài đặt AI", "regenRulesSummary", () => regenRulesSummary__(...a)); }
export async function saveRulesSummary(...a: Parameters<typeof saveRulesSummary__>) { return track("Admin › Cài đặt AI", "saveRulesSummary", () => saveRulesSummary__(...a)); }
export async function executeAskProposal(...a: Parameters<typeof executeAskProposal__>) { return track("Admin › Cài đặt AI", "executeAskProposal", () => executeAskProposal__(...a)); }
export async function saveFreeLimits(...a: Parameters<typeof saveFreeLimits__>) { return track("Admin › Cài đặt AI", "saveFreeLimits", () => saveFreeLimits__(...a)); }
