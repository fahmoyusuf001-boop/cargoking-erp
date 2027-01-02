import { spawn, type ChildProcess } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";

export const DUTY_PORT = Number(process.env.DUTYCALC_PORT || 8765);
export const DUTY_TOKEN = process.env.DUTYCALC_INTERNAL_TOKEN || "cargoking-duty-internal";

let child: ChildProcess | null = null;

export function dutyAppDir() {
  return path.join(process.cwd(), "vendor/dutycalc/app");
}

export function startDutyHost() {
  if (child) return;
  const appDir = dutyAppDir();
  const dataDir = process.env.DUTYCALC_DATA || path.join(process.cwd(), "data/dutycalc");
  mkdirSync(dataDir, { recursive: true });
  const letter = path.join(process.cwd(), "public/brand/letterhead.pdf");
  const target = path.join(appDir, "dutycalc/assets/cargoking-letterhead.pdf");
  if (existsSync(letter)) copyFileSync(letter, target);
  const bundled = path.join(process.cwd(), "vendor/python/bin/python3");
  const python = process.env.DUTYCALC_PYTHON || (existsSync(bundled) ? bundled : "python3");
  child = spawn(python, ["run.py", "--host", "127.0.0.1", "--port", String(DUTY_PORT), "--no-browser", "--data", dataDir], {
    cwd: appDir,
    env: { ...process.env, DUTYCALC_INTERNAL_TOKEN: DUTY_TOKEN, DUTYCALC_DATA: dataDir, DUTYCALC_PORT: String(DUTY_PORT) },
    stdio: "ignore",
  });
  child.on("exit", () => { child = null; });
}

export async function dutyFetch(pathname: string, req: Request, userName: string, admin = false, body?: Buffer) {
  startDutyHost();
  const url = new URL(req.url);
  const target = `http://127.0.0.1:${DUTY_PORT}${pathname}${url.search}`;
  const headers = new Headers();
  const type = req.headers.get("content-type");
  if (type) headers.set("content-type", type);
  headers.set("X-Duty-Token", DUTY_TOKEN);
  headers.set("X-Duty-User", userName.slice(0, 24));
  if (admin) headers.set("X-Duty-Admin", "1");
  const init: RequestInit = { method: req.method, headers };
  if (req.method !== "GET" && req.method !== "HEAD") init.body = (body ?? Buffer.from(await req.arrayBuffer())) as BodyInit;
  return fetch(target, init);
}
