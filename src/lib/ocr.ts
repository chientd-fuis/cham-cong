/*
 * Gọi Google Gemini (GEMINI_API_KEY, nhiều key cách dấu phẩy) – nhiều key, model dự phòng, diễn giải lỗi.
 * Dùng cho các chức năng AI và đọc ảnh bảng chấm công.
 */

import type { AiFeatureKey } from "./ai";
import { aiGuard, recordAiUsage } from "./ai";
import { recordAiCall } from "./ai-free";

/** Lấy JSON từ phản hồi Gemini (candidates[0].content.parts[*].text). */
export function parseGeminiResponse(body: unknown): unknown {
  const b = body as { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[]; promptFeedback?: { blockReason?: string } };
  if (b.promptFeedback?.blockReason) throw new Error(`Gemini từ chối ảnh (${b.promptFeedback.blockReason})`);
  const text = (b.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
  if (!text) throw new Error("Gemini không trả về nội dung");
  const json = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(json);
  } catch {
    throw new Error("Gemini trả về dữ liệu không đúng định dạng");
  }
}

async function withTimeout<T>(ms: number, fn: (signal: AbortSignal) => Promise<T>, slowMsg: string) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fn(ctrl.signal);
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new Error(slowMsg);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Danh sách API key Gemini, thử lần lượt khi key trước hết lượt miễn phí:
 * GEMINI_API_KEY – nhiều key thì ghi cách nhau dấu phẩy.
 * Lưu ý: hạn mức miễn phí tính theo PROJECT Google Cloud → mỗi key phải thuộc 1 project khác nhau
 * (key tạo trong cùng 1 project dùng chung hạn mức, chuyển sang cũng vô ích).
 */
export function geminiKeys(env: Record<string, string | undefined> = process.env) {
  return (env.GEMINI_API_KEY ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter((k, i, a) => k && a.indexOf(k) === i);
}

export const geminiConfigured = () => geminiKeys().length > 0;

/** Cặp (key, model) vừa hết lượt → bỏ qua một lúc cho đỡ tốn thời gian (chỉ trong 1 instance server). */
const exhausted = new Map<string, number>();
const skipKey = (key: string, model: string) => (exhausted.get(`${key}|${model}`) ?? 0) > Date.now();
const markExhausted = (key: string, model: string, ms: number) => exhausted.set(`${key}|${model}`, Date.now() + ms);

/**
 * Giảm "suy nghĩ" cho câu hỏi chữ (trả lời nhanh, ít token): Gemini 3 → thinkingLevel "low"; 2.5 Flash / Flash-Lite → tắt.
 * Model khác (Pro…) giữ mặc định. Google báo không hỗ trợ → gọi lại không kèm cấu hình này.
 */
export function thinkingFor(model: string): Record<string, unknown> | null {
  if (/^gemini-3/.test(model)) return { thinkingLevel: "low" };
  if (/^gemini-2\.5-flash/.test(model)) return { thinkingBudget: 0 };
  return null;
}

/**
 * Gọi Gemini (generateContent). photos = data URL ảnh. schema có → trả JSON đã parse, không có → trả text.
 */
type GeminiErr = { error?: { code?: number; message?: string; status?: string; details?: { "@type"?: string; violations?: { quotaId?: string; quotaValue?: string }[]; retryDelay?: string }[] } };

/** Model thử lần lượt (mỗi model có hạn mức miễn phí riêng); từng chức năng chọn model ưu tiên ở Cài đặt AI. */
export const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-3-flash-preview"];
export const geminiModels = () => [...GEMINI_MODELS];

/** Diễn giải lỗi Gemini thành câu dễ hiểu (hết lượt theo ngày / theo phút / quá tải / key sai…). */
/** Che API key trong thông báo lỗi của Google (VD "Consumer 'api_key:AIza…' has been suspended") – không lộ ra màn hình / log. */
export const redactKeys = (t: string) => t.replace(/AIza[0-9A-Za-z_-]{20,}/g, "AIza***").replace(/api_key:[^'"\s)]+/gi, "api_key:***");

export function describeGeminiError(status: number, body: unknown, model: string): { text: string; retryable: boolean } {
  const e = (body as GeminiErr)?.error;
  const msg = redactKeys(e?.message ?? "");
  if (status === 400 && /API key/i.test(msg)) return { text: "GEMINI_API_KEY không hợp lệ", retryable: false };
  if (status === 400 && /location is not supported/i.test(msg))
    return {
      text: "Gemini không hỗ trợ vị trí máy chủ đang gọi (Vercel đang chạy ở Hong Kong) – đổi Function Region sang Singapore (sin1) trong vercel.json hoặc Vercel → Settings → Functions",
      retryable: false,
    };
  if (status === 403) return { text: `Key không có quyền dùng ${model} (${msg.slice(0, 100)})`, retryable: true };
  if (status === 404) return { text: `Không có model ${model}`, retryable: true };
  if (status === 429) {
    const v = e?.details?.flatMap((d) => d.violations ?? []) ?? [];
    const retry = e?.details?.find((d) => d.retryDelay)?.retryDelay;
    const perDay = v.find((x) => /PerDay/i.test(x.quotaId ?? ""));
    const perMin = v.find((x) => /PerMinute/i.test(x.quotaId ?? ""));
    const free = v.some((x) => /FreeTier/i.test(x.quotaId ?? "")) || /free.?tier/i.test(msg);
    if (perDay) return { text: `${model}: hết lượt ${free ? "miễn phí " : ""}trong ngày${perDay.quotaValue ? ` (${perDay.quotaValue} lượt/ngày)` : ""}`, retryable: true };
    if (perMin) return { text: `${model}: quá nhiều lượt trong 1 phút${retry ? `, thử lại sau ${retry}` : ""}`, retryable: true };
    return { text: `${model}: hết hạn mức${free ? " miễn phí" : ""}${retry ? `, thử lại sau ${retry}` : ""}`, retryable: true };
  }
  if (status === 503 || status === 500 || status === 504) return { text: `${model}: máy chủ Google đang quá tải`, retryable: true };
  return { text: `${model}: lỗi HTTP ${status}${msg ? ` – ${msg.slice(0, 120)}` : ""}`, retryable: false };
}

/**
 * Gọi Gemini (generateContent). photos = data URL ảnh. schema có → trả JSON đã parse, không có → trả text.
 * Model chính hết lượt / quá tải → tự chuyển sang model dự phòng.
 */
export async function geminiGenerate(opts: {
  prompt: string;
  photos?: string[];
  schema?: object;
  timeoutMs?: number;
  temperature?: number;
  /** chức năng AI (Cài đặt → AI): có → kiểm tra bật/tắt + giới hạn, ghi số token */
  feature?: AiFeatureKey;
  /** ai dùng – để giới hạn theo người ("user:<id>", "admin:<id>", "system") */
  actor?: string;
  /** model ưu tiên (không có → theo cài đặt chức năng / gemini-2.5-flash) */
  model?: string;
  /** lần gọi phụ của cùng 1 lượt (VD bước 2 của Hỏi AI): không kiểm tra / không tính lượt, vẫn cộng token */
  followUp?: boolean;
}): Promise<unknown> {
  const keys = geminiKeys();
  if (!keys.length) throw new Error("Chưa cấu hình GEMINI_API_KEY");
  let preferred = opts.model ?? "";
  if (opts.feature && !opts.followUp) {
    const g = await aiGuard(opts.feature, opts.actor); // ném lỗi dễ hiểu nếu tắt / hết lượt / hết ngân sách
    preferred = preferred || g.model;
  }
  const record = async (body: unknown, model: string) => {
    if (!opts.feature) return;
    const tokens = (body as { usageMetadata?: { totalTokenCount?: number } })?.usageMetadata?.totalTokenCount ?? 0;
    await recordAiUsage(opts.feature, opts.actor ?? "system", tokens, model, !opts.followUp);
  };
  const parts: unknown[] = [{ text: opts.prompt }];
  for (const p of opts.photos ?? []) {
    const m = /^data:(image\/[a-z+]+|application\/pdf);base64,(.+)$/i.exec(p); // ảnh, hoặc PDF (báo cáo KiotViet)
    if (m) parts.push({ inline_data: { mime_type: m[1], data: m[2] } });
  }
  // câu hỏi chữ (không ảnh) → giảm suy nghĩ cho nhanh; đọc ảnh giữ mặc định (cần chính xác)
  const fast = !(opts.photos?.length);
  let noThinking = false;
  const payload = (model: string) => {
    const th = fast && !noThinking ? thinkingFor(model) : null;
    return JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: opts.temperature ?? 0,
        ...(opts.schema ? { responseMimeType: "application/json", responseSchema: opts.schema } : {}),
        ...(th ? { thinkingConfig: th } : {}),
      },
    });
  };
  const deadline = Date.now() + (opts.timeoutMs ?? 50_000);
  const errors: string[] = [];
  let quota = false;
  const badKeys = new Set<string>(); // key sai / bị khoá → bỏ hẳn trong lượt này
  const deadModels = new Set<string>(); // model không tồn tại (404) → bỏ luôn với mọi key
  // ưu tiên model tốt nhất: thử model chính với MỌI key trước, hết mới xuống model dự phòng
  const models = preferred ? [preferred, ...geminiModels().filter((m) => m !== preferred)] : geminiModels();
  const pairs = models.flatMap((model) => keys.map((key, ki) => ({ model, key, label: keys.length > 1 ? `${model} (key ${ki + 1})` : model })));
  const fresh = pairs.filter((p) => !skipKey(p.key, p.model));
  for (const { model, key, label } of fresh.length ? fresh : pairs) {
    if (badKeys.has(key) || deadModels.has(model)) continue;
    for (let attempt = 0; attempt < 2; attempt++) {
      const left = deadline - Date.now();
      if (left < 3_000) break;
      let res: { ok: true; body: unknown } | { ok: false; status: number; body: unknown };
      try {
        res = await withTimeout(
          Math.min(left, 30_000),
          async (signal) => {
            const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
              method: "POST",
              signal,
              headers: { "content-type": "application/json", "x-goog-api-key": key },
              body: payload(model),
            });
            const j = await r.json().catch(() => ({}));
            return r.ok ? { ok: true as const, body: j } : { ok: false as const, status: r.status, body: j };
          },
          `${label}: đọc quá lâu`,
        );
      } catch (e) {
        await recordAiCall(key, model, 0); // quá giờ: Google có thể vẫn tính lượt
        errors.push((e as Error).message);
        // model chậm là do phía model (không phải key) → đổi key vẫn chậm, hết giờ mà chưa thử model dự phòng.
        // Còn model khác → bỏ model này trong lượt, chuyển thẳng sang model dự phòng.
        if ((e as Error).message === `${label}: đọc quá lâu` && models.some((m) => m !== model && !deadModels.has(m))) deadModels.add(model);
        break; // quá lâu → thử model / key khác
      }
      {
        const pd = !res.ok && res.status === 429 ? /PerDay/i.test(JSON.stringify(res.body)) : false;
        await recordAiCall(key, model, res.ok ? 200 : res.status, res.body, pd);
      }
      if (res.ok) {
        await record(res.body, model);
        if (opts.schema) return parseGeminiResponse(res.body);
        const b = res.body as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
        return (b.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
      }
      const d = describeGeminiError(res.status, res.body, label);
      if (res.status === 400 && !noThinking && /thinking/i.test(JSON.stringify(res.body))) {
        noThinking = true; // model không nhận cấu hình suy nghĩ → gọi lại bình thường
        attempt--;
        continue;
      }
      if (res.status === 404) {
        // model không có (bị Google gỡ / key không được dùng) → bỏ model này với MỌI key trong 6 giờ, sang model khác ngay
        deadModels.add(model);
        for (const k of keys) markExhausted(k, model, 6 * 3600_000);
        errors.push(`Không có model ${model}`);
        break;
      }
      if (res.status === 400 && /API key/i.test(JSON.stringify(res.body))) {
        // key sai / bị thu hồi → thử key khác (chỉ báo lỗi khi mọi key đều sai)
        badKeys.add(key);
        errors.push(keys.length > 1 ? `key ${keys.indexOf(key) + 1} không hợp lệ` : d.text);
        if (badKeys.size === keys.length) throw new Error(keys.length > 1 ? "Tất cả GEMINI_API_KEY đều không hợp lệ" : d.text);
        break;
      }
      if (!d.retryable) throw new Error(d.text);
      if (res.status === 429) {
        quota = true;
        // hết lượt trong ngày → bỏ qua cặp key+model này 1 giờ; quá nhiều lượt/phút → 1 phút
        markExhausted(key, model, /trong ngày/.test(d.text) ? 3600_000 : 60_000);
      }
      // quá tải tạm thời (503) → chờ chút thử lại đúng model này 1 lần; hết lượt → sang model khác luôn
      if (attempt === 0 && res.status >= 500) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      errors.push(d.text);
      break;
    }
  }
  throw new Error(
    `Gemini chưa đọc được: ${errors.join("; ") || "hết thời gian"}.` +
      (quota
        ? ` Gói miễn phí của ${keys.length > 1 ? `cả ${keys.length} key` : "key"} đã hết lượt – thêm key ở project Google khác (GEMINI_API_KEY, cách dấu phẩy), bật billing (aistudio.google.com → Billing) hoặc thử lại sau.`
        : " Thử lại sau ít phút hoặc nhập tay."),
  );
}

/* ---------- Ảnh bảng chấm công (giấy / ảnh chụp màn hình app chấm công) ---------- */
const ATTENDANCE_PROMPT = `Ảnh là bảng / sổ chấm công của quán (viết tay, in, hoặc chụp màn hình file Excel / app chấm công).
Liệt kê TẤT CẢ lượt làm việc đọc được, mỗi lượt 1 bản ghi:
- employee_name: tên nhân viên của lượt đó (tiêu đề bảng, cột tên, hoặc dòng ghi tên). Không thấy tên → null.
- date: ngày làm, viết đúng như trên ảnh kiểu ngày/tháng[/năm] (VD 8/11 hoặc 08/11/2026). Không tự thêm năm.
- check_in: giờ vào HH:mm. check_out: giờ ra HH:mm. Không có → null. Ghi "chưa kết thúc" / bỏ trống giờ ra → check_out null.
- shift: tên ca nếu có ghi (VD "Ca Sáng", "Chiều", "Tối", "S", "C", "T"). Các ca của quán: {SHIFTS}.
Bảng dạng mỗi ngày nhiều dòng giờ: dòng giờ vào và dòng giờ ra liền nhau tạo thành 1 lượt (giờ lẻ thứ 1,3,5… là vào; 2,4,6… là ra).
Bảng dạng lịch chỉ đánh dấu ca (VD ô ghi "S", "C", "x" theo ngày) → mỗi ô 1 bản ghi, check_in/check_out null, shift = ca.
Bỏ qua cột Đi trễ, Về sớm, Tổng thời gian, Tiền công. Không bịa số – chữ mờ không đọc được thì bỏ qua lượt đó.`;

export async function readAttendancePhotos(photos: string[], refMonth: string, shiftNames: string[], actor?: string) {
  const json = await geminiGenerate({
    feature: "attendanceOcr",
    actor,
    prompt: ATTENDANCE_PROMPT.replace("{SHIFTS}", shiftNames.join(", ") || "không rõ"),
    photos,
    timeoutMs: 55_000,
    schema: {
      type: "OBJECT",
      properties: {
        records: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              employee_name: { type: "STRING", nullable: true },
              date: { type: "STRING", nullable: true },
              check_in: { type: "STRING", nullable: true },
              check_out: { type: "STRING", nullable: true },
              shift: { type: "STRING", nullable: true },
            },
          },
        },
      },
    },
  });
  return json;
}
