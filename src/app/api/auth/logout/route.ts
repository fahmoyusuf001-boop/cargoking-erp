import { relativeRedirect } from "@/lib/http";

export async function POST() {
  const res = relativeRedirect("/login");
  res.cookies.set("ck_session", "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}
