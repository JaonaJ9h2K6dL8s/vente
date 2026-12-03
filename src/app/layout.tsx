import type { Metadata } from "next";
import { Manrope } from "next/font/google";
import "./globals.css";
import ThemeRegistry from "./ThemeRegistry";
import ServerStatus from "@/components/ServerStatus";

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ALTENIA TECHNOLOGIE — Espace de gestion",
  description: "Application de gestion des ventes en ligne",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr">
      <body className={manrope.variable}>
        <ThemeRegistry>
          {children}
          <ServerStatus />
        </ThemeRegistry>
      </body>
    </html>
  );
}
