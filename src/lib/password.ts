import { randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from "crypto";
import { promisify } from "util";

/*
 * ĐĂNG NHẬP BẰNG TÊN ĐĂNG NHẬP / MẬT KHẨU (không dùng Gmail).
 *  - Mật khẩu lưu dạng mã hoá một chiều (scrypt + salt ngẫu nhiên) – không ai xem lại được, kể cả admin.
 *  - Mỗi tài khoản có 1 "email nội bộ" làm định danh (phiên đăng nhập, hồ sơ, quyền đều dùng email):
 *      nhân viên  <username>@tk.durianhouse.local
 *      admin      <username>@admin.durianhouse.local
 *      Admin Tổng admin@owner.durianhouse.local
 */

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const PW_MIN = 6;
export const PW_MAX = 100;
export const USERNAME_RE = /^[a-z0-9._]{4,30}$/;
export const USERNAME_HINT = "4–30 ký tự: chữ thường không dấu, số, dấu chấm hoặc gạch dưới";
/** sai liên tiếp N lần → khoá M phút */
export const PW_MAX_FAILS = 5;
export const PW_LOCK_MINUTES = 15;

const LOCAL_DOMAIN = "@tk.durianhouse.local";
const ADMIN_DOMAIN = "@admin.durianhouse.local";
const OWNER_DOMAIN = "@owner.durianhouse.local";
export const localEmailOf = (username: string) => `${username}${LOCAL_DOMAIN}`;
/** email nội bộ của nhân viên */
export const isLocalEmail = (email?: string | null) => !!email && email.toLowerCase().endsWith(LOCAL_DOMAIN);
/** email nội bộ của tài khoản admin */
export const adminEmailOf = (username: string) => `${username}${ADMIN_DOMAIN}`;
/** tên đăng nhập Admin Tổng (cố định "admin") */
/** Tên đăng nhập cố định của Admin Tổng (mật khẩu: OWNER_PASSWORD hoặc đã đổi trong app). */
export const ownerUsername = () => "admin";
export const ownerEmail = () => `${ownerUsername()}${OWNER_DOMAIN}`;
/** email nội bộ → tên đăng nhập (hiển thị) */
export const usernameOfEmail = (email?: string | null) => (email ? email.split("@")[0] : "");

export const normUsername = (v: unknown) => String(v ?? "").trim().toLowerCase();

/** Lỗi khi đặt mật khẩu mới (null = hợp lệ). */
export function pwError(pw: string, confirm?: string) {
  if (pw.length < PW_MIN) return `Mật khẩu ít nhất ${PW_MIN} ký tự`;
  if (pw.length > PW_MAX) return "Mật khẩu quá dài";
  if (confirm !== undefined && pw !== confirm) return "Nhập lại mật khẩu không khớp";
  return null;
}
export function usernameError(u: string) {
  if (!USERNAME_RE.test(u)) return `Tên đăng nhập: ${USERNAME_HINT}`;
  if (/^[._]|[._]$|\.\./.test(u)) return "Tên đăng nhập không bắt đầu / kết thúc bằng dấu chấm, gạch dưới";
  return null;
}

/** "scrypt$<salt hex>$<hash hex>" */
export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  const h = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString("hex")}$${h.toString("hex")}`;
}

export async function verifyPassword(pw: string, stored?: string | null) {
  if (!stored) return false;
  const [kind, saltHex, hashHex] = stored.split("$");
  if (kind !== "scrypt" || !saltHex || !hashHex) return false;
  const want = Buffer.from(hashHex, "hex");
  const got = await scrypt(pw, Buffer.from(saltHex, "hex"), want.length);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Mật khẩu tạm admin cấp: dh-xxxx (dễ đọc qua tin nhắn) */
export function tempPassword() {
  return `dh-${randomInt(1000, 10000)}`;
}

/** Gợi ý tên đăng nhập từ họ tên. */
export function suggestUsername(email?: string | null, name?: string | null) {
  const base = (name || (email ? usernameOfEmail(email) : ""))
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/\s+/g, ".")
    .replace(/[^a-z0-9._]/g, "")
    .replace(/^[._]+|[._]+$/g, "")
    .slice(0, 30);
  return base.length >= 4 ? base : "";
}
