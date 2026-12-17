"use server";
import { track } from "@/lib/error-log";
import { revalidatePath } from "next/cache";
import { AdminAccount, AdminLoginSession, Store } from "@/lib/models";
import { assertOwner } from "@/lib/guards";
import { adminActor } from "@/lib/admin-session";
import { audit } from "@/lib/audit";
import { connectDB } from "@/lib/db";
import { adminEmailOf, hashPassword, normUsername, ownerUsername, pwError, usernameError } from "@/lib/password";
import { errMsg, str, type FormState } from "./types";

/* Admin Tổng quản lý admin (tên đăng nhập / mật khẩu): tạo tài khoản, đổi tên, đặt lại mật khẩu, khoá, xoá, đăng xuất. */

/** cơ sở quản lý (chọn nhiều; không chọn = mọi cơ sở) – chỉ nhận id cơ sở có thật */
async function storesOf(fd: FormData) {
  const ids = [...new Set(fd.getAll("storeIds").map(String).filter((x) => /^[a-f\d]{24}$/i.test(x)))];
  return ids.length ? (await Store.find({ _id: { $in: ids } }).select("_id").lean()).map((s) => s._id) : [];
}

/** Đăng xuất mọi phiên của 1 tài khoản (hoặc 1 thiết bị). */
async function revoke(accountId: unknown, by: string, deviceId?: string) {
  await AdminLoginSession.updateMany({ accountId, revokedAt: null, ...(deviceId ? { deviceId } : {}) }, { $set: { revokedAt: new Date(), revokedBy: by } });
}


const done = () => {
  revalidatePath("/admin/admins");
  return { ok: true } as const;
};

async function load(fd: FormData) {
  const owner = await assertOwner();
  await connectDB();
  const acc = await AdminAccount.findById(str(fd.get("id")));
  if (!acc) throw new Error("Không tìm thấy tài khoản admin");
  return { owner, acc, actor: adminActor(owner) };
}

/** Admin Tổng tạo tài khoản admin (tên đăng nhập + mật khẩu) – có hiệu lực ngay. */
async function addAdminAccount__(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const owner = await assertOwner();
    await connectDB();
    const username = normUsername(fd.get("username"));
    const password = String(fd.get("password") ?? "");
    const name = str(fd.get("name")).replace(/\s+/g, " ").slice(0, 60);
    const err = usernameError(username) ?? pwError(password);
    if (err) return { error: err };
    if (username === ownerUsername()) return { error: "Đây là tên đăng nhập của Admin Tổng" };
    if (name.length < 2) return { error: "Nhập tên hiển thị" };
    const email = adminEmailOf(username);
    if (await AdminAccount.exists({ $or: [{ username }, { email }] })) return { error: `Tên đăng nhập “${username}” đã có admin dùng` };
    const storeIds = await storesOf(fd);
    // admin mới: mặc định không vào app nhân viên (tick sau ở thẻ tài khoản)
    const acc = await AdminAccount.create({ email, username, passwordHash: await hashPassword(password), passwordChangedAt: new Date(), name, storeIds, status: "ACTIVE", approvedBy: owner.email, approvedAt: new Date(), userApp: false });
    await audit(adminActor(owner), "admin.account.approve", { type: "AdminAccount", id: String(acc._id) }, null, { username, name, storeIds: storeIds.map(String) });
    return done();
  } catch (e) {
    return errMsg(e);
  }
}

/** Lưu tên, ghi chú, cơ sở; tài khoản đang chờ → duyệt luôn. */
async function saveAdminAccount__(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const { owner, acc, actor } = await load(fd);
    const name = str(fd.get("name")).replace(/\s+/g, " ").slice(0, 60);
    if (name.length < 2) return { error: "Tên quá ngắn" };
    const before = { name: acc.name, status: acc.status };
    const approve = str(fd.get("approve")) === "1" && acc.status !== "ACTIVE";
    const userApp = fd.get("userApp") === "on"; // được vào app nhân viên (riêng tài khoản này)
    const storeIds = await storesOf(fd);
    acc.set({ name, note: str(fd.get("note")).slice(0, 200), userApp, storeIds });
    if (approve) acc.set({ status: "ACTIVE", approvedBy: owner.email, approvedAt: new Date() });
    await acc.save();
    await audit(actor, approve ? "admin.account.approve" : "admin.account.update", { type: "AdminAccount", id: String(acc._id) }, before, {
      name,
      status: acc.status,
      userApp,
      storeIds: storeIds.map(String),
    });
    return done();
  } catch (e) {
    return errMsg(e);
  }
}

async function setAdminStatus__(_: FormState, fd: FormData): Promise<FormState> {
  try {
    const { acc, actor } = await load(fd);
    const op = str(fd.get("op"));
    if (op === "logout") await revoke(acc._id, "Admin Tổng đăng xuất");
    else if (op === "password") {
      const password = String(fd.get("password") ?? "");
      const err = pwError(password);
      if (err) return { error: err };
      acc.set({ passwordHash: await hashPassword(password), passwordChangedAt: new Date(), pwFails: 0, pwLockUntil: undefined });
      await acc.save();
      await revoke(acc._id, "Admin Tổng đặt lại mật khẩu");
    } else if (op === "block") {
      acc.status = "BLOCKED";
      await acc.save();
      await revoke(acc._id, "Admin Tổng khoá tài khoản");
    } else if (op === "unblock") {
      acc.status = "ACTIVE";
      await acc.save();
    } else if (op === "delete") {
      await revoke(acc._id, "Admin Tổng xoá tài khoản");
      await AdminAccount.deleteOne({ _id: acc._id });
    } else return { error: "Thao tác không hợp lệ" };
    await audit(actor, `admin.account.${op}`, { type: "AdminAccount", id: String(acc._id) }, { name: acc.name, username: acc.username }, null);
    return done();
  } catch (e) {
    return errMsg(e);
  }
}

/* ---- Log lỗi hệ thống (lib/error-log.ts): mọi lỗi của các thao tác trong file này ---- */
export async function addAdminAccount(...a: Parameters<typeof addAdminAccount__>) { return track("Admin › Quản lý admin", "addAdminAccount", () => addAdminAccount__(...a)); }
export async function saveAdminAccount(...a: Parameters<typeof saveAdminAccount__>) { return track("Admin › Quản lý admin", "saveAdminAccount", () => saveAdminAccount__(...a)); }
export async function setAdminStatus(...a: Parameters<typeof setAdminStatus__>) { return track("Admin › Quản lý admin", "setAdminStatus", () => setAdminStatus__(...a)); }
