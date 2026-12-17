"use client";
import { useState, useTransition } from "react";
import { Copy, Loader2 } from "lucide-react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { adminSetLogin } from "../../../actions/login-accounts";

/* Hồ sơ nhân viên → Tài khoản đăng nhập: tạo tên đăng nhập / đặt lại mật khẩu. */

const randomPw = () => `dh-${Math.floor(1000 + Math.random() * 9000)}`;

export default function LoginAccountCard(p: {
  userId: string;
  username: string | null;
  suggested: string;
  mustChange: boolean;
  locked: boolean;
  canEdit: boolean;
  appUrl: string;
}) {
  const [username, setUsername] = useState(p.suggested);
  const [password, setPassword] = useState(randomPw);
  const [mustChange, setMustChange] = useState(true);
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ username: string; password: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  const run = (fn: () => Promise<{ ok?: boolean; error?: string; username?: string; password?: string }>, after?: (r: { username?: string; password?: string }) => void) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (r.error) return setError(r.error);
      after?.(r);
    });

  const message = result
    ? `Tài khoản Durian House của bạn:\n• Vào: ${p.appUrl}/login\n• Tên đăng nhập: ${result.username}\n• Mật khẩu${mustChange ? " tạm" : ""}: ${result.password}${mustChange ? "\nĐăng nhập xong app sẽ yêu cầu đặt mật khẩu mới." : ""}`
    : "";

  return (
    <div className="space-y-3 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        <dt className="text-ink/60">Tên đăng nhập</dt>
        <dd>
          {p.username ? (
            <span className="font-semibold text-good">
              ✓ {p.username}
              {p.mustChange && <span className="ml-2 font-normal text-warn">· chưa đổi mật khẩu tạm</span>}
              {p.locked && <span className="ml-2 font-normal text-red-700">· đang bị khoá 15 phút (sai mật khẩu nhiều lần)</span>}
            </span>
          ) : (
            <span className="text-ink/60">Chưa có</span>
          )}
        </dd>
      </dl>

      {result && (
        <div className="space-y-2 rounded-lg border border-good/40 bg-good/10 p-3">
          <p className="font-semibold text-good">✓ Đã {p.username ? "đặt lại mật khẩu" : "tạo tài khoản"} – gửi cho nhân viên (chỉ hiện 1 lần):</p>
          <pre className="whitespace-pre-wrap rounded bg-surface p-2 font-mono text-xs">{message}</pre>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              navigator.clipboard?.writeText(message).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            <Copy size={14} /> {copied ? "Đã chép" : "Chép tin nhắn"}
          </Button>
        </div>
      )}
      {error && <Alert tone="red">{error}</Alert>}

      {p.canEdit && (
        <>
          {!open ? (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant={p.username ? "ghost" : "primary"} onClick={() => { setOpen(true); setResult(null); setPassword(randomPw()); }}>
                {p.username ? "Đặt lại mật khẩu" : "Tạo tên đăng nhập & mật khẩu"}
              </Button>
            </div>
          ) : (
            <form
              className="space-y-3 rounded-lg border border-line p-3"
              onSubmit={(e) => {
                e.preventDefault();
                run(
                  () => adminSetLogin({ userId: p.userId, username: p.username ? undefined : username, password, mustChange }),
                  (r) => {
                    setResult({ username: r.username!, password: r.password! });
                    setOpen(false);
                  },
                );
              }}
            >
              {!p.username && (
                <Field label="Tên đăng nhập" hint="4–30 ký tự: chữ thường không dấu, số, dấu . hoặc _">
                  <Input value={username} onChange={(e) => setUsername(e.target.value)} required autoComplete="off" />
                </Field>
              )}
              <Field label={p.username ? "Mật khẩu mới" : "Mật khẩu"} hint="Ít nhất 6 ký tự. Lưu dạng mã hoá – sau khi lưu không xem lại được.">
                <span className="flex gap-2">
                  <Input value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} autoComplete="off" className="font-mono" />
                  <Button type="button" variant="ghost" onClick={() => setPassword(randomPw())}>
                    Tạo ngẫu nhiên
                  </Button>
                </span>
              </Field>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} />
                Bắt nhân viên đổi mật khẩu khi đăng nhập lần đầu
              </label>
              <div className="flex gap-2">
                <Button type="submit" disabled={pending}>
                  {pending && <Loader2 size={14} className="animate-spin" />} {p.username ? "Đặt lại" : "Tạo tài khoản"}
                </Button>
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                  Huỷ
                </Button>
              </div>
              {p.username && <p className="text-xs text-ink/60">Máy đang đăng nhập bằng mật khẩu cũ sẽ bị đăng xuất.</p>}
            </form>
          )}

        </>
      )}

    </div>
  );
}
