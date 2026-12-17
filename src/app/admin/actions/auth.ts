"use server";
import { track } from "@/lib/error-log";
import { redirect } from "next/navigation";
import { recordActivity } from "@/lib/activity-server";
import { adminActor, clearAdminCookie, getAdmin } from "@/lib/admin-session";
import { startAdminSession } from "@/lib/admin-enter";
import type { FormState } from "./types";

/* Admin đăng nhập bằng tên đăng nhập / mật khẩu do Admin Tổng tạo ở mục Quản lý admin. */

/** Nút "Vào trang quản lý" (chỉ hiện sau khi admin tự thoát – bình thường vào tự động qua /api/admin/enter). */
async function adminEnter__(_: FormState): Promise<FormState> {
  const r = await startAdminSession();
  if (!r.ok) return { error: r.error };
  redirect("/admin");
}

async function adminLogout__() {
  const a = await getAdmin().catch(() => null);
  if (a?.kind === "ADMIN") await recordActivity(adminActor(a), "admin.logout");
  await clearAdminCookie();
  redirect("/admin/login?out=1");
}

/* ---- Log lỗi hệ thống (lib/error-log.ts): mọi lỗi của các thao tác trong file này ---- */
export async function adminEnter(...a: Parameters<typeof adminEnter__>) { return track("Admin › Đăng nhập", "adminEnter", () => adminEnter__(...a)); }
export async function adminLogout(...a: Parameters<typeof adminLogout__>) { return track("Admin › Đăng nhập", "adminLogout", () => adminLogout__(...a)); }

/** Admin Tổng / admin tự đổi mật khẩu trang quản lý (Cài đặt → Mật khẩu của bạn). */
async function changeAdminPassword__(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const { assertAdmin } = await import("@/lib/guards");
    const { connectDB } = await import("@/lib/db");
    const { AdminAccount, Settings } = await import("@/lib/models");
    const { hashPassword, pwError, verifyPassword } = await import("@/lib/password");
    const { timingSafeEqual } = await import("node:crypto");
    const me = await assertAdmin();
    const current = String(fd.get("current") ?? "");
    const password = String(fd.get("password") ?? "");
    const err = pwError(password, String(fd.get("confirm") ?? ""));
    if (err) return { error: err };
    await connectDB();
    if (me.kind === "OWNER") {
      const s = await Settings.findOne({ key: "main" }).select("ownerPasswordHash").lean();
      const env = process.env.OWNER_PASSWORD || "";
      const ok = s?.ownerPasswordHash
        ? await verifyPassword(current, s.ownerPasswordHash)
        : !!env && Buffer.from(current).length === Buffer.from(env).length && timingSafeEqual(Buffer.from(current), Buffer.from(env));
      if (!ok) return { error: "Mật khẩu hiện tại không đúng" };
      await Settings.updateOne({ key: "main" }, { $set: { ownerPasswordHash: await hashPassword(password), ownerPasswordChangedAt: new Date() } });
    } else {
      const acc = await AdminAccount.findById(me.accountId).select("passwordHash").lean();
      if (!acc || !(await verifyPassword(current, acc.passwordHash))) return { error: "Mật khẩu hiện tại không đúng" };
      await AdminAccount.updateOne({ _id: acc._id }, { $set: { passwordHash: await hashPassword(password), passwordChangedAt: new Date() } });
    }
    await recordActivity(adminActor(me), "admin.password");
    return { ok: true };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
export async function changeAdminPassword(...a: Parameters<typeof changeAdminPassword__>) { return track("Admin › Đăng nhập", "changeAdminPassword", () => changeAdminPassword__(...a)); }
