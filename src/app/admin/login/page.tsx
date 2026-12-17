import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdmin } from "@/lib/admin-session";
import { getSessionEmail, isOwnerEmail } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { AdminAccount } from "@/lib/models";
import { ensureSeed } from "@/lib/settings";
import { Logo } from "@/components/Logo";
import { Alert, Card } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { SignOutButton } from "@/components/user/AuthButtons";
import { PasswordLogin } from "@/components/user/PasswordForms";
import { APP_NAME } from "@/lib/brand";
import { usernameOfEmail } from "@/lib/password";
import { adminEnter } from "../actions/auth";

export const dynamic = "force-dynamic";

/** Đăng nhập trang quản lý: Admin Tổng (tên "admin") hoặc admin do Admin Tổng tạo – tên đăng nhập + mật khẩu. */
export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<{ out?: string; denied?: string }> }) {
  await ensureSeed();
  if (await getAdmin()) redirect("/admin");
  const { out, denied } = await searchParams;
  const email = await getSessionEmail();
  if (email && isOwnerEmail(email)) redirect("/admin");
  await connectDB();
  const acc = email ? await AdminAccount.findOne({ email }).select("name status").lean() : null;
  // admin đã đăng nhập → vào thẳng trang quản lý (trừ khi vừa tự bấm Thoát)
  if (acc?.status === "ACTIVE" && !out && !denied) redirect("/api/admin/enter");

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col items-center justify-center gap-5 p-6">
      <Logo size={110} />
      <h1 className="text-xl font-bold text-accent">Quản lý {APP_NAME}</h1>
      {out && <Alert tone="green">Đã thoát trang quản lý.</Alert>}
      {!acc ? (
        <Card className="w-full" title="Đăng nhập trang quản lý">
          {email && <Alert tone="yellow">Tài khoản đang đăng nhập ({usernameOfEmail(email)}) không phải admin – đăng nhập bằng tài khoản admin.</Alert>}
          <p className="mb-3 text-sm text-ink/70">Dành cho Admin Tổng và admin. Tài khoản admin do Admin Tổng tạo ở mục Quản lý admin.</p>
          <PasswordLogin provider="admin" next="/api/admin/enter" />
        </Card>
      ) : (
        <Card className="w-full" title={usernameOfEmail(email)}>
          {acc.status === "ACTIVE" ? (
            <ActionForm action={adminEnter} submitLabel="Vào trang quản lý" successText="">
              <p className="text-sm">
                Xin chào <b>{acc.name}</b>.
              </p>
            </ActionForm>
          ) : (
            <Alert tone="red">Tài khoản admin này đã bị Admin Tổng khoá.</Alert>
          )}
          <div className="mt-3 border-t border-line pt-3 text-center">
            <SignOutButton callbackUrl="/admin/login" />
            <p className="mt-1 text-xs text-ink/50">Đăng xuất để dùng tài khoản khác</p>
          </div>
        </Card>
      )}
      <Link href="/login" className="text-sm text-accent underline">
        Về trang nhân viên
      </Link>
    </main>
  );
}
