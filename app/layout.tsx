import type { Metadata } from "next";
import { DM_Sans, IBM_Plex_Mono } from "next/font/google";
import { AppNav } from "@/components/AppNav";
import "./globals.css";

const dmSans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
});

const ibmMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "Milo",
  description: "Unified agentic platform — gateway, skills, self-improvement",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${dmSans.variable} ${ibmMono.variable}`}>
      <body style={{ fontFamily: "var(--font-sans), sans-serif" }}>
        <div className="shell">
          <AppNav />
          <div className="main">{children}</div>
        </div>
      </body>
    </html>
  );
}
