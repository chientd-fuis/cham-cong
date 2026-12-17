import { requireOwner } from "@/lib/guards";
import { AdminAccount, AdminLoginLog, AdminLoginSession, Settings, Store } from "@/lib/models";
import { parseUA } from "@/lib/device";
import { viDateTime } from "@/lib/time";
import { usernameOfEmail } from "@/lib/password";
import { ActionForm } from "@/components/ActionForm";
import { Badge, Card, Empty, Field, Input, PageTitle } from "@/components/ui";
import { addAdminAccount, saveAdminAccount, setAdminStatus } from "../../actions/admins";

export const dynamic = "force-dynamic";

const ONLINE_MS = 5 * 60_000;
const ST = { PENDING: ["Chờ duyệt", "orange"], ACTIVE: ["Đang hoạt động", "green"], BLOCKED: ["Đã khoá", "red"] } as const;
const devName = (ua?: string | null) => {
  const u = parseUA(ua ?? "");
  return [u.model || u.os, u.browser].filter((x) => x && x !== "Khác").join(" · ") || "Không rõ";
};
type Dev = { deviceId: string; userAgent?: string | null; ip?: string | null; firstSeenAt?: Date | null; lastSeenAt?: Date | null };
/** Chọn cơ sở admin quản lý (nhiều cơ sở; không chọn = mọi cơ sở) */
function StoreBoxes({ stores, value = [] }: { stores: { id: string; name: string }[]; value?: readonly string[] }) {
  return (
    <div className="rounded-xl bg-cream p-2.5">
      <p className="mb-1 text-xs font-semibold text-accent">Cơ sở quản lý</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {stores.map((s) => (
          <label key={s.id} className="flex items-center gap-1.5">
            <input type="checkbox" name="storeIds" value={s.id} defaultChecked={value.includes(s.id)} className="accent-secondary" />
            {s.name}
          </label>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-ink/55">
        Chọn được nhiều cơ sở. Không chọn = quản lý <b>mọi cơ sở</b>. Yêu cầu làm thêm giờ / đổi ca / chấm công bù của cơ sở nào sẽ ghi tên admin quản lý cơ sở đó (Tổng quan,
        Yêu cầu, tin Telegram) để gắn trách nhiệm – admin khác vẫn thấy và duyệt được.
      </p>
    </div>
  );
}

/** Admin Tổng: danh sách admin (tên đăng nhập / mật khẩu) – tạo tài khoản, đổi tên, đặt lại mật khẩu, khoá, xoá, đăng xuất. */
export default async function AdminsPage() {
  await requireOwner();
  const list = await AdminAccount.find().sort({ status: 1, lastLoginAt: -1, createdAt: -1 }).lean();
  // tài khoản cũ chưa đặt riêng "Cho vào app nhân viên" → mặc định theo cài đặt chung trước đây
  const settings = await Settings.findOne({ key: "main" }).select("adminUserApp").lean();
  const stores = (await Store.find({ active: { $ne: false } }).select("name").sort({ name: 1 }).lean()).map((s) => ({ id: String(s._id), name: s.name }));
  const storeName = new Map(stores.map((s) => [s.id, s.name]));
  const now = Date.now();
  const [sessions, logs] = await Promise.all([
    AdminLoginSession.find({ accountId: { $in: list.map((a) => a._id) }, revokedAt: null, expiresAt: { $gt: new Date() } }).lean(),
    AdminLoginLog.find({ kind: { $in: ["PASSWORD", "GOOGLE"] }, displayName: { $in: list.map((a) => a.username ?? usernameOfEmail(a.email)) } }).sort({ createdAt: -1 }).limit(300).lean(),
  ]);

  return (
    <>
      <PageTitle sub="Chỉ Admin Tổng tạo tài khoản admin ở đây; admin đăng nhập bằng tên đăng nhập + mật khẩu tại /admin/login. Admin dùng được mọi chức năng quản lý (trừ trang này – chỉ Admin Tổng).">
        Quản lý admin
      </PageTitle>

      <Card title="➕ Thêm admin">
        <ActionForm action={addAdminAccount} submitLabel="Thêm admin" successText="Đã tạo – gửi tên đăng nhập + mật khẩu cho admin, đăng nhập tại /admin/login" className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="Tên đăng nhập" hint="Chữ thường không dấu, số, . _"><Input name="username" required autoComplete="off" autoCapitalize="none" placeholder="VD lan.quanly" /></Field>
            <Field label="Mật khẩu" hint="Ít nhất 6 ký tự"><Input name="password" required minLength={6} autoComplete="new-password" /></Field>
            <Field label="Tên hiển thị" hint="Ghi vào lịch sử thao tác"><Input name="name" required placeholder="VD Lan – Cơ sở 1" /></Field>
          </div>
          <StoreBoxes stores={stores} />
        </ActionForm>
      </Card>

      {!list.length && <Empty>Chưa có admin nào</Empty>}
      <div className="grid gap-4 xl:grid-cols-2">
        {list.map((a) => {
          const id = String(a._id);
          const mine = sessions.filter((s) => String(s.accountId) === id);
          const online = mine.some((s) => now - (s.lastSeenAt ?? s.createdAt).getTime() < ONLINE_MS);
          const st = ST[a.status as keyof typeof ST];
          const uname = a.username ?? usernameOfEmail(a.email);
          const myLogs = logs.filter((l) => l.displayName === uname).slice(0, 5);
          const devs = a.devices as Dev[];
          return (
            <Card
              key={id}
              title={`${a.name} · ${uname}`}
              actions={
                <span className="flex items-center gap-1.5">
                  {online && <span className="tbs-live-dot" title="Đang online" />}
                  <Badge tone={st[1]}>{st[0]}</Badge>
                </span>
              }
            >
              <p className="mb-2 text-xs text-ink/60">
                Lần vào gần nhất: {a.lastLoginAt ? viDateTime(a.lastLoginAt) : "chưa"}
                {a.lastIp && ` · IP ${a.lastIp}`}
                {a.lastUserAgent && ` · ${devName(a.lastUserAgent)}`} · {mine.length} phiên đang mở
                {a.approvedAt && ` · duyệt ${viDateTime(a.approvedAt)}`}
              </p>
              <p className="mb-2 text-xs">
                🏪 Quản lý:{" "}
                <b>{(a.storeIds ?? []).length ? (a.storeIds ?? []).map((s: unknown) => storeName.get(String(s)) ?? "?").join(", ") : "Mọi cơ sở"}</b>
              </p>

              <ActionForm action={saveAdminAccount} submitLabel={a.status === "PENDING" ? "Duyệt & lưu" : "Lưu"} successText="Đã lưu" className="space-y-2">
                <input type="hidden" name="id" value={id} />
                {a.status === "PENDING" && <input type="hidden" name="approve" value="1" />}
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="Tên hiển thị"><Input name="name" defaultValue={a.name} required /></Field>
                  <Field label="Ghi chú"><Input name="note" defaultValue={a.note ?? ""} placeholder="VD Quản lý CS1" /></Field>
                </div>
                <StoreBoxes stores={stores} value={(a.storeIds ?? []).map(String)} />
                <label className="flex items-start gap-2 rounded-xl bg-cream px-3 py-2 text-sm ring-1 ring-line">
                  <input type="checkbox" name="userApp" defaultChecked={a.userApp ?? settings?.adminUserApp === true} className="mt-0.5 h-4 w-4" />
                  <span>
                    <b>Cho vào app nhân viên</b>
                    <span className="block text-xs text-ink/60">
                      Tài khoản này cần có hồ sơ nhân viên (Nhân viên → hồ sơ cho admin). Tick → thấy nút “📱 App nhân viên” trên trang quản lý để chấm công, xem lương. Không tick → đăng nhập
                      luôn vào trang quản lý.
                    </span>
                  </span>
                </label>
              </ActionForm>

              {devs.length > 0 && (
                <details className="mt-3 border-t border-line pt-2 text-xs">
                  <summary className="cursor-pointer font-semibold text-accent">Thiết bị đã đăng nhập ({devs.length})</summary>
                  <ul className="mt-1 space-y-1">
                    {devs.map((d) => (
                      <li key={d.deviceId}>
                        <b>{devName(d.userAgent)}</b> {d.ip && `· IP ${d.ip}`}
                        <span className="block text-ink/60">
                          Lần đầu {d.firstSeenAt ? viDateTime(d.firstSeenAt) : "?"} · gần nhất {d.lastSeenAt ? viDateTime(d.lastSeenAt) : "?"}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {myLogs.length > 0 && (
                <details className="mt-2 text-xs">
                  <summary className="cursor-pointer text-accent">Lịch sử đăng nhập gần đây</summary>
                  <ul className="mt-1 space-y-0.5 text-ink/70">
                    {myLogs.map((l) => (
                      <li key={String(l._id)}>
                        {viDateTime(l.createdAt)} · {l.success ? "✓" : "✗ bị từ chối"} · IP {l.ip} · {devName(l.userAgent)}
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              <ActionForm action={setAdminStatus} submitLabel="Đặt lại mật khẩu" variant="outline" successText="Đã đặt mật khẩu mới – admin bị đăng xuất, đăng nhập lại bằng mật khẩu mới" className="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-2">
                <input type="hidden" name="id" value={id} />
                <input type="hidden" name="op" value="password" />
                <Field label="Mật khẩu mới"><Input name="password" required minLength={6} autoComplete="new-password" className="!w-48" /></Field>
              </ActionForm>

              <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-2">
                {mine.length > 0 && (
                  <ActionForm action={setAdminStatus} submitLabel="Đăng xuất" variant="outline" successText="Đã đăng xuất">
                    <input type="hidden" name="id" value={id} />
                    <input type="hidden" name="op" value="logout" />
                  </ActionForm>
                )}
                {a.status !== "PENDING" && (
                  <ActionForm action={setAdminStatus} submitLabel={a.status === "BLOCKED" ? "Mở khoá" : "Khoá"} variant="outline" successText="" confirm={a.status === "BLOCKED" ? undefined : `Khoá ${a.name}? Admin bị đăng xuất và không vào được trang quản lý.`}>
                    <input type="hidden" name="id" value={id} />
                    <input type="hidden" name="op" value={a.status === "BLOCKED" ? "unblock" : "block"} />
                  </ActionForm>
                )}
                <ActionForm action={setAdminStatus} submitLabel={a.status === "PENDING" ? "Từ chối" : "Xoá"} variant="danger" successText="" confirm={`Xoá ${uname} khỏi danh sách admin?`}>
                  <input type="hidden" name="id" value={id} />
                  <input type="hidden" name="op" value="delete" />
                </ActionForm>
              </div>
            </Card>
          );
        })}
      </div>
    </>
  );
}
