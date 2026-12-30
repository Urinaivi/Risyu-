import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Risyu+",
  description: "二人だけで使うプライベートアプリ",
  robots: { index: false, follow: false },
  icons: { icon: [{ url: "/favicon.png", type: "image/png" }, { url: "/favicon.ico", sizes: "any" }], apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Risyu+", statusBarStyle: "default" },
};

import { NoZoom } from "@/components/no-zoom";
import { TicketPopup } from "@/components/ticket-popup";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#f08fae",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ja">
      <body className="bg-bg text-text antialiased" style={{ touchAction: "manipulation" }}>{children}<NoZoom /><TicketPopup /></body>
    </html>
  );
}
