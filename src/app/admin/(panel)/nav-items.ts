import {
  BadgeCheck,
  CalendarDays,
  CalendarRange,
  ClipboardList,
  FileSpreadsheet,
  Gift,
  Inbox,
  LayoutDashboard,
  Settings,
  ShieldCheck,
  Store,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

/** 1 trang trong menu. owner: chỉ Admin Tổng; badge: khoá số đếm (chờ duyệt…) */
export type NavLink = { href: string; label: string; owner?: boolean; badge?: string };
/** 1 mục menu trái – có thể gộp nhiều trang (tabs = hiện thanh tab đầu trang để chuyển qua lại) */
export type NavGroup = { label: string; icon: LucideIcon; links: NavLink[]; tabs?: boolean };

export const NAV: NavGroup[] = [
  { label: "Tổng quan", icon: LayoutDashboard, links: [{ href: "/admin", label: "Tổng quan" }] },
  { label: "Lịch làm việc", icon: CalendarDays, links: [{ href: "/admin/work-schedule", label: "Lịch làm việc" }] },
  { label: "Xếp ca tự động", icon: CalendarRange, links: [{ href: "/admin/schedule", label: "Xếp ca tự động", badge: "shiftRequests" }] },
  { label: "Thưởng / Phạt", icon: Gift, links: [{ href: "/admin/bonus-penalty", label: "Thưởng / Phạt" }] },
  { label: "Chấm công", icon: ClipboardList, links: [{ href: "/admin/attendance", label: "Chấm công" }] },
  { label: "Nhân viên", icon: Users, links: [{ href: "/admin/employees", label: "Nhân viên" }] },
  { label: "Bảng lương", icon: Wallet, links: [{ href: "/admin/payroll", label: "Bảng lương" }] },
  {
    label: "Duyệt đăng ký",
    icon: BadgeCheck,
    tabs: true,
    links: [
      { href: "/admin/approvals", label: "Duyệt đăng ký", badge: "approvals" },
      { href: "/admin/devices", label: "Thiết bị", badge: "devices" },
    ],
  },
  { label: "Yêu cầu", icon: Inbox, links: [{ href: "/admin/requests", label: "Yêu cầu", badge: "requests" }] },
  { label: "Xuất Excel", icon: FileSpreadsheet, links: [{ href: "/admin/export", label: "Xuất Excel" }] },
  { label: "Cơ sở", icon: Store, links: [{ href: "/admin/stores", label: "Cơ sở" }] },
  {
    label: "Quản lý admin",
    icon: ShieldCheck,
    tabs: true,
    links: [
      { href: "/admin/admins", label: "Quản lý admin", owner: true },
      { href: "/admin/activity", label: "Hoạt động admin" },
    ],
  },
  {
    // Ca làm việc & Ngày lễ nằm trong Cài đặt (thanh tab đầu trang)
    label: "Cài đặt",
    icon: Settings,
    tabs: true,
    links: [
      { href: "/admin/settings", label: "Cài đặt" },
      { href: "/admin/shifts", label: "Ca làm việc" },
      { href: "/admin/holidays", label: "Ngày lễ" },
    ],
  },
];

export type NavAccess = { owner: boolean; hide: readonly string[] };

/** Trang admin này được thấy không (Admin Tổng / chức năng đang tắt) */
export const canSee = (l: NavLink, a: NavAccess) =>
  !a.hide.some((h) => l.href === h || l.href.startsWith(`${h}/`)) && (a.owner || !l.owner);

/** đường dẫn hiện tại thuộc trang này (kể cả trang con) */
export const onPage = (path: string, href: string) => (href === "/admin" ? path === "/admin" : path === href || path.startsWith(`${href}/`));

/** trang con đang mở trong nhóm: khớp đường dẫn dài nhất (VD /admin/attendance/abc không tính là /admin/attendance) */
export const activeLink = (path: string, links: NavLink[]) =>
  links.filter((l) => onPage(path, l.href)).sort((a, b) => b.href.length - a.href.length)[0];
