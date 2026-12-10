import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "اتلو آنلاین | بازی دو نفره با رمز اتاق",
  description:
    "بازی کلاسیک اتلو (Othello / Reversi) دو نفره آنلاین با ساخت رمز اتاق اختصاصی و بازی با ربات",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fa" dir="rtl">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-[#07130f] text-slate-100 antialiased selection:bg-emerald-500/30">
        {children}
      </body>
    </html>
  );
}
