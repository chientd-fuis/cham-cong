/*
 * Quyền quản lý cho NHÂN VIÊN (admin cấp ở trang Nhân viên): xếp ca / thưởng-phạt / duyệt đổi ca-làm hộ trong các cơ sở được giao.
 * Admin không phân quyền: mọi admin dùng được mọi chức năng; riêng Quản lý admin chỉ Admin Tổng.
 */
export const STAFF_PERMS = [
  { key: "schedule", label: "Xếp ca tự động", hint: "Xếp ca / duyệt đăng ký ca ở cơ sở được giao" },
  { key: "bonus", label: "Thưởng / phạt", hint: "Tạo thưởng / phạt; chỉ sửa / xoá được cái mình tạo" },
  { key: "cover", label: "Duyệt đổi ca / làm hộ", hint: "Duyệt yêu cầu đổi ca, nhờ làm hộ ở cơ sở được giao" },
] as const;
export type StaffPerm = (typeof STAFF_PERMS)[number]["key"];
export const isStaffPerm = (v: unknown): v is StaffPerm => typeof v === "string" && STAFF_PERMS.some((p) => p.key === v);

/** Cơ sở nhân viên được quản lý: cơ sở gốc + cơ sở admin giao thêm. */
export function managedStoreIds(u: { storeId?: unknown; managerStoreIds?: unknown[] | null }) {
  return [...new Set([u.storeId, ...(u.managerStoreIds ?? [])].filter(Boolean).map(String))];
}
export const staffCan = (u: { managerPerms?: string[] | null } | null | undefined, perm: StaffPerm) => !!u?.managerPerms?.includes(perm);

