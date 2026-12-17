"use server";
import { revalidatePath } from "next/cache";
import { connectDB } from "@/lib/db";
import { User } from "@/lib/models";
import { getCurrentUser } from "@/lib/guards";
import { getSettings } from "@/lib/settings";
import { track } from "@/lib/error-log";
import { hashPassword, localEmailOf, normUsername, pwError, usernameError, verifyPassword } from "@/lib/password";

/*
 * App nhân viên – tên đăng nhập / mật khẩu (lib/password.ts):
 *  - đăng ký mới bằng tên đăng nhập (Cài đặt cho phép – mặc định bật) → khai báo thông tin (onboarding) → chờ admin duyệt
 *  - đổi mật khẩu (luôn được) · đặt mật khẩu lần đầu khi đang dùng mật khẩu tạm admin cấp
 * Sau khi đổi mật khẩu, màn hình gọi lại signIn("password") để phiên hiện tại không bị đăng xuất.
 */

export type PwResult = { ok?: boolean; error?: string; username?: string };

const selfAllowed = async () => (await getSettings()).userSelfPassword !== false;

async function registerWithPassword__(i: { username: string; password: string; confirm: string }): Promise<PwResult> {
  if (!(await selfAllowed())) return { error: "Đang tắt tự đăng ký – nhờ quản lý / admin tạo tài khoản cho bạn" };
  const username = normUsername(i?.username);
  const err = usernameError(username) ?? pwError(String(i?.password ?? ""), String(i?.confirm ?? ""));
  if (err) return { error: err };
  await connectDB();
  if (await User.exists({ $or: [{ username }, { email: localEmailOf(username) }] })) return { error: `Tên đăng nhập “${username}” đã có người dùng` };
  await User.create({
    email: localEmailOf(username),
    username,
    passwordHash: await hashPassword(i.password),
    passwordChangedAt: new Date(),
    status: "NEW",
  });
  return { ok: true, username };
}

/** Tên đăng nhập còn dùng được không (màn đăng ký / tự tạo). */
async function checkUsername__(raw: string): Promise<{ ok: boolean; message: string }> {
  const username = normUsername(raw);
  const err = usernameError(username);
  if (err) return { ok: false, message: err };
  await connectDB();
  const taken = await User.exists({ $or: [{ username }, { email: localEmailOf(username) }] });
  return taken ? { ok: false, message: "Tên này đã có người dùng" } : { ok: true, message: "Tên này dùng được" };
}

async function changeMyPassword__(i: { current: string; password: string; confirm: string }): Promise<PwResult> {
  const me = await getCurrentUser();
  if (!me) return { error: "Hết phiên đăng nhập – đăng nhập lại" };
  if (!me.passwordHash || !me.username) return { error: "Bạn chưa có tên đăng nhập" };
  const err = pwError(String(i?.password ?? ""), String(i?.confirm ?? ""));
  if (err) return { error: err };
  if (!(await verifyPassword(String(i?.current ?? ""), me.passwordHash))) return { error: "Mật khẩu hiện tại không đúng" };
  await User.updateOne({ _id: me._id }, { $set: { passwordHash: await hashPassword(i.password), passwordChangedAt: new Date(), mustChangePassword: false } });
  revalidatePath("/account");
  return { ok: true, username: me.username };
}

/** Lần đầu đăng nhập bằng mật khẩu tạm admin cấp → đặt mật khẩu của mình. */
async function setFirstPassword__(i: { password: string; confirm: string }): Promise<PwResult> {
  const me = await getCurrentUser();
  if (!me) return { error: "Hết phiên đăng nhập – đăng nhập lại" };
  if (!me.mustChangePassword || !me.username) return { ok: true, username: me.username ?? undefined };
  const err = pwError(String(i?.password ?? ""), String(i?.confirm ?? ""));
  if (err) return { error: err };
  if (await verifyPassword(i.password, me.passwordHash)) return { error: "Mật khẩu mới phải khác mật khẩu tạm" };
  await User.updateOne({ _id: me._id }, { $set: { passwordHash: await hashPassword(i.password), passwordChangedAt: new Date(), mustChangePassword: false } });
  return { ok: true, username: me.username };
}

export async function registerWithPassword(...a: Parameters<typeof registerWithPassword__>) { return track("Đăng nhập", "registerWithPassword", () => registerWithPassword__(...a)); }
export async function checkUsername(...a: Parameters<typeof checkUsername__>) { return track("Đăng nhập", "checkUsername", () => checkUsername__(...a)); }
export async function changeMyPassword(...a: Parameters<typeof changeMyPassword__>) { return track("App nhân viên", "changeMyPassword", () => changeMyPassword__(...a)); }
export async function setFirstPassword(...a: Parameters<typeof setFirstPassword__>) { return track("App nhân viên", "setFirstPassword", () => setFirstPassword__(...a)); }
