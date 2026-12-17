import type { NextAuthOptions } from "next-auth";
import { timingSafeEqual } from "node:crypto";
import CredentialsProvider from "next-auth/providers/credentials";
import { normUsername, ownerEmail, ownerUsername, PW_LOCK_MINUTES, PW_MAX_FAILS, verifyPassword } from "./password";
import { getServerSession } from "next-auth";
import { connectDB } from "./db";
import { AdminAccount, AdminLoginLog, Settings, User } from "./models";

/** Email nội bộ của phiên đăng nhập là Admin Tổng (tên "admin"). */
export function isOwnerEmail(email?: string | null) {
  return !!email && email.toLowerCase() === ownerEmail();
}

/** Tài khoản là admin (Admin Tổng / admin đang hoạt động) → đăng nhập xong luôn vào trang quản lý. */
export async function isAdminEmail(email?: string | null) {
  if (!email) return false;
  if (isOwnerEmail(email)) return true;
  await connectDB();
  return !!(await AdminAccount.exists({ email: email.toLowerCase(), status: "ACTIVE" }));
}

/**
 * Tài khoản admin có bị chặn khỏi app nhân viên không (kể cả khi có hồ sơ nhân viên adminStaff để có dòng bảng lương).
 *  - Admin: tick riêng từng tài khoản ở Quản lý admin (AdminAccount.userApp); tài khoản cũ chưa đặt → theo Settings.adminUserApp.
 *  - Admin Tổng: Cài đặt → "Cho phép chính Admin Tổng vào app nhân viên" (Settings.ownerUserApp).
 * Nhân viên cần quản lý dùng role quản lý ở app User.
 */
export async function userAppBlocked(email?: string | null) {
  if (!email) return false;
  await connectDB();
  if (isOwnerEmail(email)) {
    const s = await Settings.findOne({ key: "main" }).select("ownerUserApp").lean();
    return s?.ownerUserApp !== true;
  }
  const acc = await AdminAccount.findOne({ email: email.toLowerCase(), status: "ACTIVE" }).select("userApp").lean();
  if (!acc) return false; // không phải admin đang hoạt động → nhân viên bình thường
  if (typeof acc.userApp === "boolean") return !acc.userApp;
  const s = await Settings.findOne({ key: "main" }).select("adminUserApp").lean();
  return s?.adminUserApp !== true;
}

export const authOptions: NextAuthOptions = {
  providers: [
    // NHÂN VIÊN: tên đăng nhập / mật khẩu (lib/password.ts) – trả về email nội bộ của hồ sơ
    CredentialsProvider({
      id: "password",
      name: "Tên đăng nhập",
      credentials: { username: { type: "text" }, password: { type: "password" } },
      async authorize(c) {
        const username = normUsername(c?.username);
        const pw = String(c?.password ?? "");
        if (!username || !pw) throw new Error("Nhập tên đăng nhập và mật khẩu");
        await connectDB();
        const u = await User.findOne({ username }).select("email passwordHash pwFails pwLockUntil status name").lean();
        if (!u?.passwordHash) throw new Error("Sai tên đăng nhập hoặc mật khẩu");
        const now = Date.now();
        if (u.pwLockUntil && u.pwLockUntil.getTime() > now) {
          const m = Math.ceil((u.pwLockUntil.getTime() - now) / 60_000);
          throw new Error(`Sai quá ${PW_MAX_FAILS} lần – tạm khoá, thử lại sau ${m} phút`);
        }
        if (!(await verifyPassword(pw, u.passwordHash))) {
          const fails = (u.pwFails || 0) + 1;
          if (fails >= PW_MAX_FAILS) {
            await User.updateOne({ _id: u._id }, { $set: { pwFails: 0, pwLockUntil: new Date(now + PW_LOCK_MINUTES * 60_000) } });
            throw new Error(`Sai quá ${PW_MAX_FAILS} lần – tạm khoá ${PW_LOCK_MINUTES} phút`);
          }
          await User.updateOne({ _id: u._id }, { $set: { pwFails: fails } });
          throw new Error(`Sai tên đăng nhập hoặc mật khẩu. Còn ${PW_MAX_FAILS - fails} lần thử.`);
        }
        await User.updateOne({ _id: u._id }, { $set: { pwFails: 0 }, $unset: { pwLockUntil: 1 } });
        return { id: String(u._id), email: u.email, name: u.name || username };
      },
    }),
    // TRANG QUẢN LÝ: Admin Tổng ("admin" / OWNER_PASSWORD hoặc đã đổi trong app) + admin do Admin Tổng tạo
    CredentialsProvider({
      id: "admin",
      name: "Quản lý",
      credentials: { username: { type: "text" }, password: { type: "password" } },
      async authorize(c) {
        const username = normUsername(c?.username);
        const pw = String(c?.password ?? "");
        if (!username || !pw) throw new Error("Nhập tên đăng nhập và mật khẩu");
        await connectDB();
        const now = Date.now();
        const lockMsg = (until: Date) => `Sai quá ${PW_MAX_FAILS} lần – tạm khoá, thử lại sau ${Math.ceil((until.getTime() - now) / 60_000)} phút`;
        if (username === ownerUsername()) {
          const s = await Settings.findOne({ key: "main" }).select("ownerPasswordHash ownerPwFails ownerPwLockUntil").lean();
          if (s?.ownerPwLockUntil && s.ownerPwLockUntil.getTime() > now) throw new Error(lockMsg(s.ownerPwLockUntil));
          const ok = s?.ownerPasswordHash ? await verifyPassword(pw, s.ownerPasswordHash) : envOwnerPasswordOk(pw);
          if (!ok) {
            const fails = (s?.ownerPwFails || 0) + 1;
            const lock = fails >= PW_MAX_FAILS;
            await Settings.updateOne({ key: "main" }, { $set: lock ? { ownerPwFails: 0, ownerPwLockUntil: new Date(now + PW_LOCK_MINUTES * 60_000) } : { ownerPwFails: fails } });
            await AdminLoginLog.create({ kind: "OWNER", displayName: username, success: false }).catch(() => {});
            throw new Error(lock ? `Sai quá ${PW_MAX_FAILS} lần – tạm khoá ${PW_LOCK_MINUTES} phút` : `Sai tên đăng nhập hoặc mật khẩu. Còn ${PW_MAX_FAILS - fails} lần thử.`);
          }
          await Settings.updateOne({ key: "main" }, { $set: { ownerPwFails: 0 }, $unset: { ownerPwLockUntil: 1 } });
          await AdminLoginLog.create({ kind: "OWNER", displayName: username, success: true }).catch(() => {});
          return { id: "owner", email: ownerEmail(), name: "Admin Tổng" };
        }
        const a = await AdminAccount.findOne({ username }).select("email name passwordHash pwFails pwLockUntil status").lean();
        if (!a?.passwordHash) throw new Error("Sai tên đăng nhập hoặc mật khẩu");
        if (a.pwLockUntil && a.pwLockUntil.getTime() > now) throw new Error(lockMsg(a.pwLockUntil));
        if (!(await verifyPassword(pw, a.passwordHash))) {
          const fails = (a.pwFails || 0) + 1;
          const lock = fails >= PW_MAX_FAILS;
          await AdminAccount.updateOne({ _id: a._id }, { $set: lock ? { pwFails: 0, pwLockUntil: new Date(now + PW_LOCK_MINUTES * 60_000) } : { pwFails: fails } });
          await AdminLoginLog.create({ kind: "PASSWORD", displayName: username, success: false }).catch(() => {});
          throw new Error(lock ? `Sai quá ${PW_MAX_FAILS} lần – tạm khoá ${PW_LOCK_MINUTES} phút` : `Sai tên đăng nhập hoặc mật khẩu. Còn ${PW_MAX_FAILS - fails} lần thử.`);
        }
        if (a.status !== "ACTIVE") throw new Error("Tài khoản admin này đã bị Admin Tổng khoá");
        await AdminAccount.updateOne({ _id: a._id }, { $set: { pwFails: 0 }, $unset: { pwLockUntil: 1 } });
        return { id: String(a._id), email: a.email, name: a.name };
      },
    }),
  ],
  session: { strategy: "jwt", maxAge: 30 * 24 * 3600 },
  pages: { signIn: "/login" },
  callbacks: {
    // phiên đăng nhập bằng mật khẩu: nhớ lúc đăng nhập → đổi mật khẩu sau đó thì phiên cũ hết hiệu lực (lib/guards.ts)
    async jwt({ token, account }) {
      if (account?.provider === "password") token.pwAt = Date.now();
      else if (account) delete token.pwAt;
      return token;
    },
    async session({ session, token }) {
      (session as { pwAt?: number }).pwAt = typeof token.pwAt === "number" ? token.pwAt : undefined;
      return session;
    },
    // chỉ có đăng nhập tên đăng nhập / mật khẩu – hồ sơ đã có sẵn (authorize)
    async signIn({ user }) {
      return !!user.email;
    },
  },
};

/** Lúc đăng nhập bằng mật khẩu nhân viên (ms) – undefined = phiên trang quản lý. */
export async function getSessionPwAt() {
  const s = await getServerSession(authOptions);
  return (s as { pwAt?: number } | null)?.pwAt;
}

/** Mật khẩu Admin Tổng trong env (OWNER_PASSWORD) – chỉ dùng khi chưa đổi mật khẩu trong app. */
function envOwnerPasswordOk(pw: string) {
  const want = process.env.OWNER_PASSWORD || "";
  if (!want) return false;
  const a = Buffer.from(pw);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function getSessionEmail() {
  const s = await getServerSession(authOptions);
  return s?.user?.email?.toLowerCase() ?? null;
}
