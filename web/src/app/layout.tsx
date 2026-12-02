import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "GnoForge AI — Remix IDE, AI Security Auditor & GRC20 Token Studio for Gno.land",
  description:
    "AI-powered browser IDE, no-code GRC20 custom token launcher, deterministic security auditor, and live Onyx-1 Realm caller for Gno.land.",
  icons: {
    icon: [
      { url: "/gnoforge-favicon.png", type: "image/png" },
      { url: "/favicon.ico" },
    ],
    shortcut: "/gnoforge-favicon.png",
    apple: "/gnoforge-favicon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-[#0B0F17] text-slate-100 overflow-x-hidden selection:bg-cyan-500/30`}
      >
        {children}
      </body>
    </html>
  );
}
