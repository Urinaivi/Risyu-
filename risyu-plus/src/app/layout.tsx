import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Risyu+",
  description: "二人だけで使うプライベートアプリ",
  robots: { index: false, follow: false },
  icons: { icon: [{ url: "/favicon.png", type: "image/png" }, { url: "/favicon.ico", sizes: "any" }], apple: "/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Risyu+", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f08fae",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ja">
      <body className="bg-bg text-text antialiased">{children}</body>
    </html>
  );
}
