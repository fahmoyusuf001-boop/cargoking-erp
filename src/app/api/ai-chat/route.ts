import { NextResponse } from "next/server";
import { canUseAiChat, type ChatTurn } from "@/lib/ai-chat";
import { getCurrentUser } from "@/lib/session";
import { answerChat, chatStatus } from "@/server/ai-chat";
import { guardFormPost } from "@/server/form-submit-guard";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseAiChat(user)) return NextResponse.json({ error: "The AI Assistant is for office staff dashboards." }, { status: 403 });
  return NextResponse.json(await chatStatus(user));
}

export async function POST(req: Request) {
  return guardFormPost(req, () => guardedPost(req));
}

async function guardedPost(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!canUseAiChat(user)) return NextResponse.json({ error: "The AI Assistant is for office staff dashboards." }, { status: 403 });

  const body = await req.json().catch(() => ({})) as { message?: unknown; history?: unknown };
  const history = Array.isArray(body.history)
    ? body.history.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const turn = item as { role?: unknown; content?: unknown };
      if ((turn.role !== "user" && turn.role !== "assistant") || typeof turn.content !== "string") return [];
      return [{ role: turn.role, content: turn.content.slice(0, 2000) } satisfies ChatTurn];
    }).slice(-8)
    : [];

  const result = await answerChat({ user, message: String(body.message || ""), history });
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({
    reply: result.reply,
    remaining: result.remaining,
    used: result.used,
    limit: result.limit,
    resetAt: result.resetAt,
    limited: result.limited,
    source: result.source,
    options: "options" in result ? result.options : undefined,
    choices: "choices" in result ? result.choices : undefined,
    readOnly: true,
  });
}
