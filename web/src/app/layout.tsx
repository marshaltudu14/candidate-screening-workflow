import type { Metadata, Viewport } from "next";
import { Noto_Sans, Noto_Sans_Devanagari } from "next/font/google";
import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/AppShell";
import "./globals.css";

// Downloaded at build time and served from this site, so the pages make no font requests elsewhere.
const latin = Noto_Sans({ subsets: ["latin", "latin-ext"], weight: ["400", "600"], variable: "--font-latin" });
const devanagari = Noto_Sans_Devanagari({ subsets: ["devanagari"], weight: ["400", "600"], variable: "--font-devanagari" });

export const metadata: Metadata = { title: "Candidate screening", icons: { icon: "data:," } };
export const viewport: Viewport = {
  viewportFit: "cover",
  colorScheme: "light",
  themeColor: "#FFFFFF",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${latin.variable} ${devanagari.variable}`}>
      <body className="font-sans">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
