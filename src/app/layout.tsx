import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CargoKing ERP",
  description: "Clearing, forwarding and accounts for CargoKing Express Limited",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
