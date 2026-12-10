import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pdfkit", "exceljs", "bcryptjs", "@prisma/client", "nodemailer"],
};

export default nextConfig;
