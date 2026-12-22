import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

function pythonBin(): string {
  const bundled = path.join(process.cwd(), "vendor/python/bin/python3");
  return process.env.DUTYCALC_PYTHON || (existsSync(bundled) ? bundled : "python3");
}

function runCheck(rows: { description: string; hsCode: string }[]): Promise<boolean[]> {
  const appDir = path.join(process.cwd(), "vendor/dutycalc/app");
  const script = `
import json, sys
sys.path.insert(0, sys.argv[1])
from dutycalc.hscheck import description_warning
rows = json.load(sys.stdin)
print(json.dumps([bool(description_warning(row.get("description"), row.get("hsCode"))) for row in rows]))
`;
  return new Promise((resolve, reject) => {
    const child = spawn(pythonBin(), ["-c", script, appDir], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("HS description check timed out"));
    }, 20000);
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(stderr.trim() || `HS description check exited ${code}`));
        return;
      }
      try {
        const parsed = JSON.parse(stdout.trim().split("\n").pop() || "[]") as unknown;
        if (!Array.isArray(parsed) || parsed.length !== rows.length) throw new Error("HS description check returned the wrong shape");
        resolve(parsed.map(Boolean));
      } catch (error) {
        reject(error instanceof Error ? error : new Error("HS description check failed"));
      }
    });
    child.stdin.end(JSON.stringify(rows));
  });
}

/** True when the existing EAC CET checker says the description does not fit the HS code. */
export async function hsDescriptionMismatches(rows: { description: string; hsCode: string }[]): Promise<boolean[]> {
  if (!rows.length) return [];
  return runCheck(rows);
}
