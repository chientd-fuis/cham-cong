import { requireAdmin } from "@/lib/guards";
import { ShiftTemplate, Store, User } from "@/lib/models";
import { Badge, Card, PageTitle } from "@/components/ui";
import StoreForm from "./StoreForm";
import { ActionForm } from "@/components/ActionForm";
import { testTelegram } from "../../actions/ops";

export const dynamic = "force-dynamic";

/** Cơ sở: mỗi cơ sở 1 thẻ gọn (tóm tắt) – bấm "Sửa cài đặt cơ sở" để mở form. */
export default async function StoresPage() {
  await requireAdmin();
  const [stores, counts, tpls] = await Promise.all([
    Store.find().sort({ active: -1, name: 1 }).lean(),
    User.aggregate<{ _id: string; n: number }>([{ $match: { status: "ACTIVE" } }, { $group: { _id: "$storeId", n: { $sum: 1 } } }]),
    ShiftTemplate.find({ active: true }).select("storeId startTime endTime").lean(),
  ]);
  const cnt = new Map(counts.map((c) => [String(c._id), c.n]));
  // giờ kết thúc ca muộn nhất từng cơ sở (ca qua đêm coi như muộn nhất) → gợi ý giờ chốt công ca tối
  const lastEnd = new Map<string, string>();
  for (const t of tpls) {
    const k = String(t.storeId);
    const end = t.endTime < t.startTime ? `~${t.endTime}` : t.endTime;
    const cur = lastEnd.get(k);
    if (!cur || end > cur) lastEnd.set(k, end);
  }

  return (
    <>
      <PageTitle sub="Vị trí, cách chấm công, chốt giờ công ca tối và nhóm Telegram của từng cơ sở. Cơ sở đang bật GPS mà chưa có toạ độ thì nhân viên chưa chấm công được.">
        Cơ sở
      </PageTitle>
      <div className="grid gap-4 lg:grid-cols-2">
        {stores.map((s) => {
          const id = String(s._id);
          const noLoc = s.checkGps !== false && (s.lat == null || s.lng == null);
          const methods = [
            s.checkFace !== false && (s.faceDetect !== false ? "khuôn mặt" : "chụp ảnh"),
            s.checkGps !== false && `GPS ${s.radiusM || 100}m`,
            s.checkWifi === true && "WiFi",
            s.deviceCheck !== false && "duyệt thiết bị",
          ].filter(Boolean);
          return (
            <Card
              key={id}
              title={s.name}
              actions={
                <div className="flex flex-wrap gap-1">
                  <Badge>{s.code}</Badge>
                  <Badge tone="green">{cnt.get(id) || 0} NV</Badge>
                  {!s.active && <Badge tone="red">Đã ẩn</Badge>}
                  {noLoc && <Badge tone="orange">Chưa có toạ độ</Badge>}
                </div>
              }
            >
              <dl className="grid grid-cols-[7rem_1fr] gap-x-2 gap-y-1 text-sm">
                <dt className="text-ink/60">Địa chỉ</dt>
                <dd>{s.address || "—"}</dd>
                <dt className="text-ink/60">Chấm công</dt>
                <dd>{methods.join(" · ") || "—"}</dd>
                <dt className="text-ink/60">Chốt ca tối</dt>
                <dd>{s.autoCheckoutOn ? `Bật – ${s.autoCheckoutTime || "23:00"}` : "Tắt"}</dd>
                <dt className="text-ink/60">Telegram</dt>
                <dd className="flex flex-wrap items-center gap-2">
                  {s.telegramAttendanceChatId ? "Đã cài nhóm chấm công" : "Chưa cài"}
                  {s.telegramAttendanceChatId && (
                    <ActionForm action={testTelegram} submitLabel="Gửi thử" variant="outline" successText="Đã gửi tin thử" className="inline-flex items-center gap-2">
                      <input type="hidden" name="storeId" value={id} />
                    </ActionForm>
                  )}
                </dd>
              </dl>
              <details className="mt-3 border-t border-line pt-2" open={noLoc}>
                <summary className="cursor-pointer text-sm font-semibold text-accent">Sửa cài đặt cơ sở</summary>
                <div className="mt-3">
                  <StoreForm
                    store={{
                      id,
                      code: s.code,
                      name: s.name,
                      address: s.address || "",
                      lat: s.lat ?? null,
                      lng: s.lng ?? null,
                      radiusM: s.radiusM || 100,
                      telegramAttendanceChatId: s.telegramAttendanceChatId || "",
                      active: s.active !== false,
                      checkFace: s.checkFace !== false,
                      faceDetect: s.faceDetect !== false,
                      checkGps: s.checkGps !== false,
                      checkWifi: s.checkWifi === true,
                      deviceCheck: s.deviceCheck !== false,
                      wifiName: s.wifiName || "",
                      wifiIps: s.wifiIps ?? [],
                      autoCheckoutOn: s.autoCheckoutOn === true,
                      autoCheckoutTime: s.autoCheckoutTime || "",
                      lastShiftEnd: lastEnd.get(id)?.replace("~", ""),
                    }}
                  />
                </div>
              </details>
            </Card>
          );
        })}
        <Card title="➕ Thêm cơ sở mới" className="border-2 border-dashed border-primary">
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-accent">Mở form thêm cơ sở</summary>
            <div className="mt-3">
              <StoreForm store={null} />
            </div>
          </details>
        </Card>
      </div>
    </>
  );
}
