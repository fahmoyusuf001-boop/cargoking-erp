import type { Metadata, Viewport } from "next";
import { PwaRegister } from "@/components/pwa-register";
import { SubmitGuard } from "@/components/submit-guard";
import "./globals.css";

export const metadata: Metadata = {
  title: "CargoKing ERP",
  description: "Clearing, forwarding and accounts for CargoKing Express Limited",
  applicationName: "Cargoking ERP",
  appleWebApp: {
    capable: true,
    title: "Cargoking",
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
      </head>
      <body>
        <PwaRegister />
        <SubmitGuard />
        {children}
      </body>
    </html>
  );
}
