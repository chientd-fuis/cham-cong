"use client";
import { useState, type ComponentProps, type ReactNode } from "react";
import { useSafeAction } from "@/components/useSafeAction";
import { Crosshair, MapPinned, Wifi } from "lucide-react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { currentPublicIp, saveStore } from "../../actions/ops";

export type StoreFormData = {
  id: string;
  code: string;
  name: string;
  address: string;
  lat: number | null;
  lng: number | null;
  radiusM: number;
  telegramAttendanceChatId: string;
  active: boolean;
  checkFace: boolean;
  faceDetect: boolean;
  checkGps: boolean;
  checkWifi: boolean;
  deviceCheck: boolean;
  wifiName: string;
  wifiIps: string[];
  autoCheckoutOn: boolean;
  autoCheckoutTime: string;
  /** giờ kết thúc ca muộn nhất (gợi ý giờ chốt công) */
  lastShiftEnd?: string;
};

/** 1 nhóm trong form: tiêu đề nhỏ + nội dung */
function Group({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <fieldset className="space-y-2 rounded-xl bg-cream p-3">
      <legend className="px-1 text-sm font-semibold text-accent">{title}</legend>
      {hint && <p className="text-xs text-ink/60">{hint}</p>}
      {children}
    </fieldset>
  );
}

function Toggle({ label, hint, ...p }: { label: ReactNode; hint?: string } & ComponentProps<"input">) {
  return (
    <label className={`flex items-center gap-1.5 text-sm ${p.disabled ? "opacity-50" : ""}`} title={hint}>
      <input type="checkbox" {...p} className="h-4 w-4 accent-secondary" /> {label}
    </label>
  );
}

export default function StoreForm({ store }: { store: StoreFormData | null }) {
  // lỗi → giữ nguyên dữ liệu đã nhập; lưu xong không xoá form (đang sửa cơ sở)
  const { state, pending, formRef, onSubmit } = useSafeAction(saveStore, null, { resetOnOk: false });
  const [lat, setLat] = useState(store?.lat?.toString() ?? "");
  const [lng, setLng] = useState(store?.lng?.toString() ?? "");
  const [locMsg, setLocMsg] = useState("");
  const [gps, setGps] = useState(store?.checkGps ?? true);
  const [face, setFace] = useState(store?.checkFace ?? true);
  const [wifi, setWifi] = useState(store?.checkWifi ?? false);
  const [cutoff, setCutoff] = useState(store?.autoCheckoutOn ?? false);
  const [ips, setIps] = useState((store?.wifiIps ?? []).join("\n"));
  const [ipMsg, setIpMsg] = useState("");
  const addMyIp = async () => {
    setIpMsg("Đang lấy IP…");
    try {
      const r = await currentPublicIp();
      if (!r.ip) return setIpMsg("Không lấy được IP");
      const list = ips.split(/[\s,;]+/).filter(Boolean);
      if (!list.includes(r.ip)) setIps([...list, r.ip].join("\n"));
      setIpMsg(`IP đang dùng: ${r.ip}${r.ip.includes(":") ? " (IPv6 – cả dải /64)" : ""}. Chỉ đúng khi máy đang dùng WiFi quán (tắt 4G). Nhớ bấm Lưu.`);
    } catch {
      setIpMsg("Không lấy được IP");
    }
  };
  const useHere = () =>
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLat(p.coords.latitude.toFixed(6));
        setLng(p.coords.longitude.toFixed(6));
        setLocMsg(`Sai số ±${Math.round(p.coords.accuracy)}m – nên đứng tại cửa hàng khi lấy toạ độ`);
      },
      () => setLocMsg("Không lấy được vị trí"),
      { enableHighAccuracy: true },
    );
  const pasteFromMaps = (v: string) => {
    // dán "21.0123, 105.8123" hoặc link Google Maps có @lat,lng
    const m = v.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
    if (m) {
      setLat(m[1]);
      setLng(m[2]);
    }
  };
  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-3">
      <input type="hidden" name="id" value={store?.id ?? ""} />

      <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
        <Field label="Mã"><Input name="code" defaultValue={store?.code ?? "DH-"} required /></Field>
        <Field label="Tên cơ sở"><Input name="name" defaultValue={store?.name ?? "Durian House "} required /></Field>
      </div>
      <Field label="Địa chỉ"><Input name="address" defaultValue={store?.address} /></Field>

      <Group title="📍 Vị trí">
        <Input onChange={(e) => pasteFromMaps(e.target.value)} placeholder="Dán toạ độ / link Google Maps (VD 20.9876, 105.7890)…" aria-label="Dán toạ độ" />
        <div className="grid grid-cols-3 gap-2">
          <Field label="Vĩ độ"><Input name="lat" value={lat} onChange={(e) => setLat(e.target.value)} /></Field>
          <Field label="Kinh độ"><Input name="lng" value={lng} onChange={(e) => setLng(e.target.value)} /></Field>
          <Field label="Bán kính (m)"><Input name="radiusM" type="number" min={20} defaultValue={store?.radiusM ?? 100} /></Field>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" onClick={useHere}><Crosshair size={16} /> Dùng vị trí hiện tại</Button>
          {lat && lng && (
            <a className="inline-flex items-center gap-1 text-sm text-accent underline" target="_blank" href={`https://www.google.com/maps?q=${lat},${lng}`}>
              <MapPinned size={16} /> Xem bản đồ
            </a>
          )}
        </div>
        {locMsg && <p className="text-xs text-ink/70">{locMsg}</p>}
      </Group>

      <Group title="✅ Cách chấm công" hint="Bật nhiều cách → nhân viên phải qua tất cả.">
        <div className="flex flex-wrap gap-x-5 gap-y-1.5">
          <Toggle name="checkFace" checked={face} onChange={(e) => setFace(e.target.checked)} label="Chụp chân dung" hint="Mở camera trước, chụp 1 ảnh gửi kèm lượt chấm công" />
          <Toggle name="faceDetect" defaultChecked={store?.faceDetect ?? true} disabled={!face} label="Nhận diện khuôn mặt" hint="Camera phải thấy mặt người mới chụp; máy yếu hay báo lỗi thì tắt" />
          <Toggle name="checkGps" checked={gps} onChange={(e) => setGps(e.target.checked)} label="GPS trong bán kính" />
          <Toggle name="checkWifi" checked={wifi} onChange={(e) => setWifi(e.target.checked)} label="WiFi của quán" />
          <Toggle name="deviceCheck" defaultChecked={store?.deviceCheck ?? true} label="Duyệt thiết bị" hint="Tắt → dùng máy nào (kể cả máy chung của quán) cũng chấm công được" />
        </div>
        {!gps && !wifi && <p className="text-xs text-warn">Đang tắt cả GPS và WiFi – nhân viên chấm công được ở bất kỳ đâu.</p>}
        {wifi ? (
          <div className="space-y-2 border-t border-line pt-2">
            <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
              <Field label="Tên WiFi (hiện cho NV)"><Input name="wifiName" defaultValue={store?.wifiName ?? ""} placeholder="VD DurianHouse_WiFi" /></Field>
              <Field label="IP Internet của quán" hint="Mỗi dòng 1 IP. Mở trang này trên điện thoại đang dùng WiFi quán (tắt 4G) rồi bấm “Lấy IP”.">
                <textarea name="wifiIps" rows={2} value={ips} onChange={(e) => setIps(e.target.value)} className="w-full rounded-xl border border-line-strong bg-card px-3 py-2 font-mono text-sm" placeholder="113.190.xx.xx" />
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" onClick={() => void addMyIp()}><Wifi size={16} /> Lấy IP</Button>
              {ipMsg && <span className="text-xs text-ink/70">{ipMsg}</span>}
            </div>
          </div>
        ) : (
          <>
            <input type="hidden" name="wifiIps" value={ips} />
            <input type="hidden" name="wifiName" value={store?.wifiName ?? ""} />
          </>
        )}
      </Group>

      <Group
        title="🌙 Chốt giờ công ca tối"
        hint="Check-out sau giờ chốt chỉ tính công tới giờ chốt; quá giờ chốt + 2 tiếng chưa check-out → ghi quên check-out. Hệ thống không check-out hộ."
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Toggle name="autoCheckoutOn" checked={cutoff} onChange={(e) => setCutoff(e.target.checked)} label="Bật, chốt lúc" />
          {cutoff ? (
            <Input type="time" name="autoCheckoutTime" defaultValue={store?.autoCheckoutTime || store?.lastShiftEnd || "23:00"} className="!w-28" aria-label="Giờ chốt công" />
          ) : (
            <input type="hidden" name="autoCheckoutTime" value={store?.autoCheckoutTime || "23:00"} />
          )}
          {store?.lastShiftEnd && <span className="text-xs text-ink/50">ca muộn nhất kết thúc {store.lastShiftEnd}</span>}
        </div>
      </Group>

      <Field label="Telegram chat ID nhóm chấm công" hint="Nhận tin check-in / check-out. Để trống = không gửi.">
        <Input name="telegramAttendanceChatId" defaultValue={store?.telegramAttendanceChatId ?? ""} placeholder="-100…" />
      </Field>

      {state?.error && <Alert tone="red">{state.error}</Alert>}
      {state?.ok && <Alert tone="green">Đã lưu</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Đang lưu…" : store ? "Lưu" : "Tạo cơ sở"}</Button>
        <Toggle name="active" defaultChecked={store?.active ?? true} label="Đang hoạt động" />
      </div>
    </form>
  );
}
