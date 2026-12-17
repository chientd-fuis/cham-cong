/* Đọc số tiền nhân viên / admin gõ ("30k + 20k", "1tr2", "7.060.000 đ") – hàm thuần. */


/**
 * Tính biểu thức tiền nhân viên gõ: "10000 +20000 + 20k" → 50000, "30k sữa chua + 20k ship" → 50000,
 * "1tr2 - 50k" → 1150000. Mỗi khoản bỏ chữ mô tả, lấy số tiền (lớn nhất nếu có nhiều số). Trống → 0.
 * ok = false nếu có khoản không có số.
 */
export function evalMoneyExpr(input: string): { value: number; ok: boolean; items: number } {
  const s = (input ?? "").trim();
  if (!s) return { value: 0, ok: true, items: 0 };
  // tách theo dấu + / − (giữ dấu); dấu "-" dính liền chữ (VD "sữa-chua") vẫn coi là dấu trừ – hiếm gặp
  const parts = s.split(/(?=[+\-−])/);
  let value = 0;
  let items = 0;
  let ok = true;
  for (const raw of parts) {
    let t = raw.trim();
    if (!t) continue;
    let sign = 1;
    if (/^[+\-−]/.test(t)) {
      sign = t[0] === "+" ? 1 : -1;
      t = t.slice(1).trim();
    }
    if (!t) continue;
    // khoản có thể kèm số lượng ("2 ly trà 30k") → lấy số tiền lớn nhất trong khoản
    const nums = [...t.matchAll(/\d[\d.,]*\s*(?:tr\d{0,3}|k|nghìn|ngàn|đ|vnd)?/gi)]
      .map((m) => parseMoney(m[0].replace(/\s+/g, "").replace(/nghìn|ngàn/i, "k").replace(/[.,]$/, "")))
      .filter((x): x is number => x != null);
    const n = nums.length ? Math.max(...nums) : null;
    if (n == null) {
      ok = false;
      continue;
    }
    value += sign * n;
    items++;
  }
  return { value, ok, items };
}

/**
 * Tách biểu thức thành từng khoản có mô tả: "30k sữa chua + 20k ship - 5k" →
 * [{amount: 30000, label: "sữa chua"}, {amount: 20000, label: "ship"}, {amount: -5000, label: ""}].
 */
export function moneyExprItems(input: string): { amount: number; label: string }[] {
  const s = (input ?? "").trim();
  if (!s) return [];
  const out: { amount: number; label: string }[] = [];
  for (const raw of s.split(/(?=[+\-−])/)) {
    let t = raw.trim();
    let sign = 1;
    if (/^[+\-−]/.test(t)) {
      sign = t[0] === "+" ? 1 : -1;
      t = t.slice(1).trim();
    }
    if (!t) continue;
    const re = /\d[\d.,]*\s*(?:tr\d{0,3}|k|nghìn|ngàn|đ|vnd)?/gi;
    const nums = [...t.matchAll(re)]
      .map((m) => parseMoney(m[0].replace(/\s+/g, "").replace(/nghìn|ngàn/i, "k").replace(/[.,]$/, "")))
      .filter((x): x is number => x != null);
    if (!nums.length) continue;
    const label = t.replace(re, " ").replace(/\s+/g, " ").replace(/^[\s:,;.-]+|[\s:,;.-]+$/g, "").trim();
    out.push({ amount: sign * Math.max(...nums), label });
  }
  return out;
}

/** "7.060.000 đ" / "7,060,000" / "7tr06" / 7060000 → 7060000. Không đọc được → null. */
export function parseMoney(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v) : null;
  if (typeof v !== "string") return null;
  let s = v.trim().toLowerCase().replace(/\s|đ|vnd|vnđ|₫/g, "");
  if (!s) return null;
  const neg = s.startsWith("-");
  s = s.replace(/^[-+]/, "");
  // 7tr06 / 7tr / 7.5tr / 850k
  const tr = /^(\d+(?:[.,]\d+)?)tr(\d{0,3})$/.exec(s);
  if (tr) {
    const base = Number(tr[1].replace(",", ".")) * 1_000_000;
    const extra = tr[2] ? Number(tr[2].padEnd(3, "0")) * 1_000 : 0;
    return (neg ? -1 : 1) * Math.round(base + extra);
  }
  const k = /^(\d+(?:[.,]\d+)?)k$/.exec(s);
  if (k) return (neg ? -1 : 1) * Math.round(Number(k[1].replace(",", ".")) * 1000);
  // dấu chấm/phẩy phân tách hàng nghìn (kiểu VN hoặc kiểu Mỹ)
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return (neg ? -1 : 1) * Number(s.replace(/[.,]/g, ""));
  if (/^\d+$/.test(s)) return (neg ? -1 : 1) * Number(s);
  return null;
}


export const vndShort = (n: number) => `${Math.round(n).toLocaleString("vi-VN")} đ`;
