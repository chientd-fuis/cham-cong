import Link from "next/link";
import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/guards";
import { AdminLoginLog, ErrorLog, PendingPhoto } from "@/lib/models";
import { getSettings } from "@/lib/settings";
import { allowedWidgets } from "@/lib/dashboard-widgets";
import { adminDashHidden } from "@/lib/theme-server";
import { saveDashWidgets } from "../../actions/appearance";
import { REQUEST_KINDS } from "@/lib/request-notify";
import { prevMonth, viDateTime } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { Alert, Badge, Card, Field, Input, LinkButton, PageTitle } from "@/components/ui";
import { disconnectDrive, saveQuietCheckin, saveAutoPenalty, saveConfig, savePhotoTempDb, saveProbationConfig, saveRequestChat, saveUserAppAccess } from "../../actions/settings";
import { autoPenaltySummary } from "@/lib/auto-penalty";
import CleanupCard from "./CleanupCard";
import { saveUserSelfPassword } from "../../actions/login-accounts";
import { changeAdminPassword } from "../../actions/auth";
import { ownerUsername, usernameOfEmail } from "@/lib/password";
import { lastAutoCleanup, latestCutoff, safeCutoff } from "@/lib/cleanup";

export const dynamic = "force-dynamic";

// dọn dữ liệu (xoá thư mục Drive) có thể chạy lâu
export const maxDuration = 60;

/** Các nhóm cài đặt (Admin Tổng) – thanh nhảy nhanh đầu trang */
const SECTIONS = [
  { id: "cham-cong", label: "⏰ Chấm công" },
  { id: "phat", label: "💸 Phạt & thử việc" },
  { id: "tai-khoan", label: "🔑 Tài khoản" },
  { id: "thong-bao", label: "📨 Thông báo" },
  { id: "luu-tru", label: "🗂 Lưu trữ & dữ liệu" },
  { id: "he-thong", label: "⚙️ Hệ thống" },
] as const;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 space-y-3">
      <h2 className="border-b border-line pb-1 text-sm font-bold uppercase tracking-wide text-ink/60">{title}</h2>
      <div className="grid gap-4 lg:grid-cols-2">{children}</div>
    </section>
  );
}

/** 1 dòng checkbox + mô tả ngắn */
function Check({ name, defaultChecked, title, hint }: { name: string; defaultChecked: boolean; title: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-0.5 h-4 w-4 shrink-0 accent-secondary" />
      <span>
        {title}
        {hint && <span className="block text-xs text-ink/60">{hint}</span>}
      </span>
    </label>
  );
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ drive?: string; msg?: string }> }) {
  const admin = await requireAdmin();
  const isOwner = admin.kind === "OWNER";
  const sp = await searchParams;
  const s = await getSettings();
  const widgets = allowedWidgets(admin);
  const dashOff = new Set(await adminDashHidden(admin.email).catch(() => []));

  const dashCard = (
    <Card title="🧭 Trang Tổng quan hiển thị gì">
      <p className="mb-2 text-xs text-ink/60">Chỉ áp dụng cho tài khoản của bạn.</p>
      <ActionForm action={saveDashWidgets} submitLabel="Lưu" successText="Đã lưu – mở Tổng quan để xem" className="space-y-1.5">
        {widgets.map((w) => (
          <div key={w.key} className={w.label.startsWith("↳") ? "pl-5" : ""}>
            <Check name="w" defaultChecked={!dashOff.has(w.key)} title={w.label.replace(/^↳ /, "")} hint={"hint" in w ? w.hint : undefined} />
          </div>
        ))}
      </ActionForm>
    </Card>
  );
  const passwordCard = (
    <Card title={`🔑 Mật khẩu của bạn (${isOwner ? ownerUsername() : usernameOfEmail(admin.email)})`}>
      <ActionForm action={changeAdminPassword} submitLabel="Đổi mật khẩu" successText="Đã đổi mật khẩu – lần đăng nhập sau dùng mật khẩu mới" className="grid gap-3 sm:grid-cols-3">
        <Field label="Mật khẩu hiện tại"><Input name="current" type="password" required autoComplete="current-password" /></Field>
        <Field label="Mật khẩu mới" hint="Ít nhất 6 ký tự"><Input name="password" type="password" required minLength={6} autoComplete="new-password" /></Field>
        <Field label="Nhập lại"><Input name="confirm" type="password" required minLength={6} autoComplete="new-password" /></Field>
      </ActionForm>
      {isOwner && <p className="mt-2 text-xs text-ink/60">Đã đổi ở đây thì OWNER_PASSWORD trong biến môi trường không còn dùng nữa.</p>}
    </Card>
  );

  // admin thường: chỉ cài đặt của riêng mình (cài đặt từng cơ sở ở trang Cơ sở)
  if (!isOwner) {
    return (
      <>
        <PageTitle sub={<>Cài đặt chung do Admin Tổng quản lý. Cài đặt từng cơ sở (cách chấm công, chốt giờ công ca tối, Telegram) ở <Link className="underline" href="/admin/stores">Cơ sở</Link>.</>}>
          Cài đặt
        </PageTitle>
        <div className="grid gap-4 lg:grid-cols-2">
          {passwordCard}
          {dashCard}
        </div>
      </>
    );
  }

  const cleanupMonths: string[] = [];
  for (let m = latestCutoff(), i = 0; i < 27; i++, m = prevMonth(m)) cleanupMonths.push(m); // gồm cả "xoá tháng này / tháng trước"
  const [logs, pending, errors24, lastAuto] = await Promise.all([
    AdminLoginLog.find().sort({ createdAt: -1 }).limit(30).lean(),
    PendingPhoto.countDocuments(),
    ErrorLog.countDocuments({ level: "error", lastAt: { $gte: new Date(Date.now() - 86_400_000) } }),
    lastAutoCleanup().catch(() => null),
  ]);
  const penalty = s.autoPenaltyOn ? autoPenaltySummary(s) : "";

  const tools = [
    { href: "/admin/settings/ai", icon: "✨", label: "Cài đặt AI", desc: "Bật / tắt, giới hạn từng chức năng AI, nội dung Trợ lý nội quy" },
    { href: "/admin/settings/help", icon: "❓", label: "Trợ giúp nhân viên", desc: "Nội dung nút “?” trên app nhân viên" },
    { href: "/admin/settings/announcements", icon: "🎁", label: "Có gì mới", desc: "Popup giới thiệu tính năng mới" },
    {
      href: "/admin/settings/privacy",
      icon: "🔒",
      label: "Chính sách quyền riêng tư",
      desc: (s.privacyVersion ?? 0) > 0 ? `Đang áp dụng v${s.privacyVersion}` : "Chưa phát hành",
      warn: !(s.privacyVersion ?? 0),
    },
    {
      href: "/admin/settings/errors",
      icon: "🐞",
      label: "Log lỗi hệ thống",
      desc: errors24 > 0 ? `${errors24} lỗi trong 24 giờ qua` : "Không có lỗi trong 24 giờ qua",
      warn: errors24 > 0,
    },
  ];

  return (
    <>
      <PageTitle>Cài đặt</PageTitle>
      <nav className="sticky top-0 z-10 -mx-1 mb-4 flex gap-1.5 overflow-x-auto bg-cream/90 px-1 py-2 backdrop-blur">
        {SECTIONS.map((x) => (
          <a key={x.id} href={`#${x.id}`} className="shrink-0 rounded-full bg-card px-3 py-1 text-xs font-semibold ring-1 ring-line hover:ring-primary-dark">
            {x.label}
          </a>
        ))}
      </nav>

      <div className="space-y-8">
        <Section id="cham-cong" title="Chấm công">
          <Card title="Quy tắc chấm công">
            <ActionForm action={saveConfig} submitLabel="Lưu" successText="Đã lưu" className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Bước làm tròn (giờ)" hint="0,5 → 4h45' = 4,5h (làm tròn xuống)"><Input name="roundStepHours" defaultValue={s.roundStepHours} /></Field>
                <Field label="Dung sai mốc 0,5 giờ (phút)" hint="VD 3 → 3h27' tính 3,5h"><Input name="roundGraceMinutes" defaultValue={s.roundGraceMinutes} /></Field>
                <Field label="Dung sai mốc tròn giờ (phút)" hint="VD 4 → 3h56' tính 4h"><Input name="roundGraceHourMinutes" defaultValue={s.roundGraceHourMinutes ?? s.roundGraceMinutes} /></Field>
                <Field label="Ngưỡng đi muộn (phút)"><Input name="lateThresholdMinutes" defaultValue={s.lateThresholdMinutes} /></Field>
                <Field label="Ngưỡng về sớm (phút)"><Input name="earlyThresholdMinutes" defaultValue={s.earlyThresholdMinutes} /></Field>
                <Field label="Chặn check-out trong (phút) sau check-in"><Input name="minCheckoutMinutes" defaultValue={s.minCheckoutMinutes} /></Field>
                <Field label="Coi là quên check-out sau (giờ)"><Input name="missingCheckoutHours" defaultValue={s.missingCheckoutHours} /></Field>
                <Field label="Số thiết bị tối đa / nhân viên" hint="Đặt riêng ở Chi tiết nhân viên → Thiết bị"><Input name="maxDevicesPerUser" defaultValue={s.maxDevicesPerUser} /></Field>
                <Field label="Sai số GPS tối đa (m)"><Input name="maxGpsAccuracyM" defaultValue={s.maxGpsAccuracyM} /></Field>
                <Field label="Phiên admin hết hạn sau (ngày)"><Input name="adminSessionDays" defaultValue={s.adminSessionDays} /></Field>
              </div>
              <Check
                name="recompute"
                defaultChecked={false}
                title={<>Tính lại giờ công <b>tháng này và tháng trước</b> theo cách làm tròn mới</>}
                hint="Bỏ qua tháng đã chốt lương. Không tick = chỉ áp dụng cho lượt chấm công mới."
              />
            </ActionForm>
          </Card>

          <div className="space-y-4">
            <Card title="Giờ cấm check-in (mọi cơ sở)">
              <ActionForm action={saveQuietCheckin} submitLabel="Lưu" successText="Đã lưu" className="space-y-2">
                <Check name="quietCheckinOn" defaultChecked={s.quietCheckinOn !== false} title={<b>Bật</b>} hint="Trong khoảng này nút CHECK-IN mờ; check-out vẫn bấm được." />
                <div className="flex flex-wrap items-center gap-2 pl-6 text-xs text-ink/70">
                  <label htmlFor="quietCheckinFrom">Từ</label>
                  <Input id="quietCheckinFrom" type="time" name="quietCheckinFrom" defaultValue={s.quietCheckinFrom || "01:00"} className="!w-28" />
                  <label htmlFor="quietCheckinTo">đến</label>
                  <Input id="quietCheckinTo" type="time" name="quietCheckinTo" defaultValue={s.quietCheckinTo || "06:00"} className="!w-28" />
                </div>
              </ActionForm>
            </Card>
            <Card>
              <p className="text-sm text-ink/70">
                Cách chấm công (khuôn mặt / GPS / WiFi), <b>chốt giờ công ca tối</b> và nhóm Telegram chấm công đặt riêng từng cơ sở ở{" "}
                <Link className="text-accent underline" href="/admin/stores">Cơ sở</Link>. Tự động tính lại giờ công ở{" "}
                <Link className="text-accent underline" href="/admin/attendance#tinh-lai-gio-cong">Chấm công → Tính lại giờ công</Link>. Ca mẫu và ngày lễ ở các tab{" "}
                <Link className="text-accent underline" href="/admin/shifts">Ca làm việc</Link> /{" "}
                <Link className="text-accent underline" href="/admin/holidays">Ngày lễ</Link>.
              </p>
            </Card>
          </div>
        </Section>

        <Section id="phat" title="Phạt & thử việc">
          <Card title="Phạt tự động" actions={penalty ? <Badge tone="red">Đang bật</Badge> : <Badge>Tắt</Badge>}>
            <ActionForm action={saveAutoPenalty} submitLabel="Lưu" successText="Đã lưu – đã tính phạt theo dữ liệu hiện tại" className="space-y-3">
              <Check
                name="autoPenaltyOn"
                defaultChecked={s.autoPenaltyOn === true}
                title={<b>Tự động phạt khi đi muộn, bỏ ca, quên chấm công</b>}
                hint="Tạo khoản “phạt tự động” ở Thưởng / phạt, tự cập nhật khi admin sửa giờ. Xoá khoản phạt = miễn phạt. Mức 0đ = không phạt loại đó."
              />
              {penalty && <p className="text-xs font-semibold text-danger">Đang phạt: {penalty}</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Áp dụng từ ngày" hint="Trống = từ ngày bật"><Input type="date" name="autoPenaltyFrom" defaultValue={s.autoPenaltyFrom ?? ""} /></Field>
                <Field label="Đi muộn (đ / lượt)" hint={`Muộn quá ${s.lateThresholdMinutes} phút`}><Input name="penaltyLateVnd" inputMode="numeric" defaultValue={s.penaltyLateVnd || 0} /></Field>
                <Field label="Đi muộn – thêm (đ / phút)" hint="VD 1000 → muộn 15' thêm 15.000đ"><Input name="penaltyLatePerMinVnd" inputMode="numeric" defaultValue={s.penaltyLatePerMinVnd || 0} /></Field>
                <Field label="Bỏ ca (đ / ca)" hint="Có ca đã duyệt mà không chấm công"><Input name="penaltyNoShowVnd" inputMode="numeric" defaultValue={s.penaltyNoShowVnd || 0} /></Field>
                <Field label="Quên check-out (đ / lượt)"><Input name="penaltyMissingOutVnd" inputMode="numeric" defaultValue={s.penaltyMissingOutVnd || 0} /></Field>
                <Field label="Quên check-in (đ / lượt)" hint="Lượt admin chấm hộ / duyệt bổ sung"><Input name="penaltyMissingInVnd" inputMode="numeric" defaultValue={s.penaltyMissingInVnd || 0} /></Field>
              </div>
            </ActionForm>
          </Card>

          <Card title="🟣 Thử việc">
            <p className="mb-3 text-xs text-ink/60">
              Lương thử việc 20.000đ/giờ. Xong <b>3 ca đầu</b> → admin <b>Nhận / Không nhận</b>; trong lúc chờ vẫn chấm công bình thường.
            </p>
            <ActionForm action={saveProbationConfig} submitLabel="Lưu" successText="Đã lưu" className="space-y-2">
              <Check name="probationTrialHalf" defaultChecked={s.probationTrialHalf !== false} title={<>3 ca thử việc tính <b>50% giờ công</b></>} hint="Bỏ tick = tính đủ giờ." />
              <Check
                name="probationMonthOn"
                defaultChecked={s.probationMonthOn !== false}
                title={<>Có <b>tháng thử việc</b></>}
                hint="Được nhận vẫn 20.000đ/giờ tới hết 1 tháng → admin xác nhận lên 22.000đ/giờ. Bỏ tick = lên chính thức ngay từ ca thứ 4."
              />
            </ActionForm>
          </Card>
        </Section>

        <Section id="tai-khoan" title="Tài khoản">
          {passwordCard}
          {dashCard}
          <Card title="Đăng ký & truy cập">
            <ActionForm action={saveUserSelfPassword} submitLabel="Lưu" successText="Đã lưu" className="space-y-2">
              <Check
                name="userSelfPassword"
                defaultChecked={s.userSelfPassword !== false}
                title={<b>Nhân viên tự đăng ký tài khoản</b>}
                hint="Trang đăng nhập có “Đăng ký tài khoản mới”, đăng ký xong chờ duyệt. Tắt = chỉ admin tạo tài khoản ở trang Nhân viên."
              />
            </ActionForm>
            <ActionForm action={saveUserAppAccess} submitLabel="Lưu" successText="Đã lưu" className="mt-3 space-y-2 border-t border-line pt-3">
              <Check
                name="ownerUserApp"
                defaultChecked={s.ownerUserApp === true}
                title={<b>Admin Tổng vào được app nhân viên</b>}
                hint={<>Cần có hồ sơ nhân viên cho Admin Tổng. Admin khác: tick riêng ở <Link className="underline" href="/admin/admins">Quản lý admin</Link>.</>}
              />
            </ActionForm>
            <p className="mt-3 border-t border-line pt-3 text-xs text-ink/60">
              Mật khẩu lưu mã hoá, sai 5 lần → khoá 15 phút. Quên mật khẩu: admin đặt lại mật khẩu tạm.
            </p>
          </Card>
        </Section>

        <Section id="thong-bao" title="Thông báo">
          <Card title="📨 Nhóm Telegram nhận yêu cầu" actions={!s.requestChatId ? <Badge tone="orange">Chưa cài</Badge> : undefined}>
            <p className="mb-2 text-xs text-ink/60">
              Yêu cầu chờ admin xác nhận (đăng ký mới, thiết bị, sửa giờ, làm ngoài giờ, thử việc, đổi ca, đăng ký ca, khiếu nại lương) và báo cáo tự dọn dữ liệu gửi về nhóm
              này. Chưa cài → gửi nhóm chấm công của từng cơ sở.
            </p>
            <ActionForm action={saveRequestChat} submitLabel="Lưu & gửi thử" successText="Đã lưu – kiểm tra tin thử trong nhóm" className="space-y-3">
              <Field label="Chat ID nhóm"><Input name="requestChatId" defaultValue={s.requestChatId ?? ""} placeholder="-100…" className="!w-56" /></Field>
              <details className="rounded-xl bg-cream p-3">
                <summary className="cursor-pointer text-sm font-semibold text-accent">Loại yêu cầu được báo</summary>
                <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                  {REQUEST_KINDS.map((k) => (
                    <Check key={k.key} name="kind" defaultChecked={!(s.requestNotifyOff as string[] | undefined)?.includes(k.key)} title={k.label} />
                  ))}
                </div>
                <p className="mt-1.5 text-xs text-ink/60">Bỏ tích = không báo Telegram (yêu cầu vẫn hiện ở mục Yêu cầu).</p>
              </details>
            </ActionForm>
          </Card>
        </Section>

        <Section id="luu-tru" title="Lưu trữ & dữ liệu">
          <Card title="Google Drive (ảnh chấm công)" actions={s.googleRefreshTokenEnc ? <Badge tone="green">Đã kết nối</Badge> : <Badge tone="red">Chưa kết nối</Badge>}>
            {sp.drive === "ok" && <Alert tone="green">Đã kết nối Google Drive.</Alert>}
            {sp.drive && sp.drive !== "ok" && <Alert tone="red">Kết nối thất bại: {sp.msg || sp.drive}</Alert>}
            <div className="mb-3 space-y-1 text-sm">
              {s.googleAccountEmail && (
                <p>
                  Tài khoản <b>{s.googleAccountEmail}</b>
                  {s.googleConnectedAt && <span className="text-xs text-ink/60"> · từ {viDateTime(s.googleConnectedAt)}</span>}
                </p>
              )}
              {s.rootDriveFolderId && (
                <p><a className="text-accent underline" target="_blank" href={`https://drive.google.com/drive/folders/${s.rootDriveFolderId}`}>Mở thư mục ảnh trên Drive</a></p>
              )}
              {pending > 0 && <p className="text-warn">{pending} ảnh đang chờ upload lại.</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <LinkButton href="/api/google/connect" prefetch={false}>{s.googleRefreshTokenEnc ? "Kết nối lại" : "Kết nối Google Drive"}</LinkButton>
              {s.googleRefreshTokenEnc && (
                <ActionForm action={disconnectDrive} submitLabel="Ngắt kết nối" variant="outline" successText="" confirm="Ngắt kết nối Drive? Ảnh mới sẽ được giữ tạm cho tới khi kết nối lại." className="inline-block" />
              )}
            </div>
            <ActionForm action={savePhotoTempDb} submitLabel="Lưu" successText="Đã lưu" className="mt-3 space-y-2 border-t border-line pt-3">
              <Check
                name="photoTempDb"
                defaultChecked={s.photoTempDb !== false}
                title={<b>Giữ ảnh tạm trong database khi Drive lỗi</b>}
                hint="Mỗi giờ tự đẩy lại lên Drive. Tắt = nhẹ database, Drive lỗi thì ảnh chỉ còn trong tin Telegram nhóm chấm công."
              />
            </ActionForm>
          </Card>
          <div className="lg:col-span-2">
            <CleanupCard months={cleanupMonths} safe={safeCutoff()} autoCleanup={!!s.autoCleanup} lastAuto={lastAuto} />
          </div>
        </Section>

        <Section id="he-thong" title="Hệ thống">
          <Card title="Nội dung & công cụ">
            <ul className="divide-y divide-line">
              {tools.map((t) => (
                <li key={t.href}>
                  <Link href={t.href} className="flex items-center gap-3 py-2 hover:bg-cream">
                    <span className="text-lg">{t.icon}</span>
                    <span className="min-w-0 flex-1">
                      <b className="block text-sm">{t.label}</b>
                      <span className={`block text-xs ${"warn" in t && t.warn ? "font-semibold text-warn" : "text-ink/60"}`}>{t.desc}</span>
                    </span>
                    <span className="text-accent">→</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Lịch sử đăng nhập admin">
            <ul className="max-h-72 space-y-1 overflow-auto text-xs">
              {logs.map((l) => (
                <li key={String(l._id)}>
                  {viDateTime(l.createdAt)} · {l.success ? <Badge tone="green">OK</Badge> : <Badge tone="red">Sai</Badge>} {l.displayName} · IP {l.ip}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-ink/60">
              Thao tác của admin: <Link className="underline" href="/admin/activity">Hoạt động admin</Link>.
            </p>
          </Card>
        </Section>
      </div>
    </>
  );
}
