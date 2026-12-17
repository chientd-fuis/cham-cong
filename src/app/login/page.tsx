import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionEmail, isAdminEmail, isOwnerEmail } from "@/lib/auth";
import { Logo } from "@/components/Logo";
import { Alert, Card } from "@/components/ui";
import { SignOutButton } from "@/components/user/AuthButtons";
import { PasswordLogin } from "@/components/user/PasswordForms";
import { getSettings } from "@/lib/settings";
import { APP_NAME, APP_TAGLINE } from "@/lib/brand";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const email = await getSessionEmail();
  const { error } = await searchParams;
  // Không tự chuyển trang khi có lỗi (VD tài khoản nghỉ việc) → tránh vòng lặp /login ⇄ /
  if (email && !error) redirect(isOwnerEmail(email) ? "/admin" : (await isAdminEmail(email)) ? "/admin/login" : "/");
  // nhân viên tự đăng ký tài khoản: mặc định bật (Cài đặt có thể tắt)
  const selfPw = (await getSettings()).userSelfPassword !== false;
  const relogin = error === "pwchanged";
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-6 p-6">
      <Logo size={160} />
      <div className="text-center">
        <h1 className="text-2xl font-bold text-accent">{APP_NAME}</h1>
        <p className="text-ink/70">{APP_TAGLINE}</p>
      </div>
      <Card className="w-full space-y-4">
        {error === "inactive" && <Alert tone="red">Tài khoản đã ngừng hoạt động. Liên hệ admin nếu đây là nhầm lẫn.</Alert>}
        {relogin && <Alert tone="orange">Mật khẩu vừa được đổi – đăng nhập lại.</Alert>}
        {email && error && !relogin ? (
          <SignOutButton />
        ) : (
          <>
            <PasswordLogin />
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              {selfPw ? (
                <Link href="/register" className="font-semibold text-accent underline">
                  Đăng ký tài khoản mới
                </Link>
              ) : (
                <span />
              )}
              <details className="text-right">
                <summary className="cursor-pointer text-accent underline">Quên mật khẩu?</summary>
                <p className="mt-1 max-w-60 text-left text-xs text-ink/70">Nhắn quản lý / admin đặt lại mật khẩu tạm cho bạn.</p>
              </details>
            </div>
          </>
        )}
        <p className="text-center text-xs text-ink/60">Tài khoản mới: điền thông tin, chọn cơ sở làm việc rồi chờ admin duyệt.</p>
      </Card>
      <Link href="/admin/login" className="text-sm text-accent underline">
        Đăng nhập trang quản lý
      </Link>
    </main>
  );
}
