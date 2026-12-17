import type { Metadata, Viewport } from "next";
import "./globals.css";
import PullToRefresh from "@/components/PullToRefresh";
import ErrorReporter from "@/components/ErrorReporter";

export const metadata: Metadata = {
  title: "Durian House – Quản lý nhân viên",
  description: "Quản lý nhân viên, chấm công và xếp lịch – Durian House",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Durian House", statusBarStyle: "default" },
  icons: { apple: "/apple-touch-icon.png" },
};

// Toàn bộ app đọc dữ liệu theo phiên đăng nhập → render động
export const dynamic = "force-dynamic";

export const viewport: Viewport = { themeColor: "#F8C51C", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen antialiased">
        {children}
        <PullToRefresh />
        <ErrorReporter />
      </body>
    </html>
  );
}
