import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pdfkit", "exceljs", "bcryptjs", "@prisma/client", "nodemailer", "unpdf", "tesseract.js", "@napi-rs/canvas"],
  // The app accepts 15 MB. Next's default proxy limit is 10 MB, which was cutting off proof-of-payment photos before that check could run.
  experimental: { middlewareClientMaxBodySize: "20mb", authInterrupts: true },
  async headers() {
    return [
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
    ];
  },
};

export default nextConfig;
