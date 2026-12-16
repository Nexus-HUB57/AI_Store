/**
 * POST /api/mcp/[name]/call — invoke a declared tool through the orchestrator.
 * Body: { tool: string, arguments?: Record<string, unknown>, callerAgent?: string }
 */
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrchestrator } from "@/lib/mcp/runtime";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  try {
    const { name } = await params;
    const body = await req.json();
    const tool = body?.tool;
    const args = body?.arguments ?? {};
    const callerAgent = body?.callerAgent;

    if (typeof tool !== "string" || !tool.trim()) {
      return NextResponse.json({ error: "missing_tool" }, { status: 400 });
    }
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      return NextResponse.json({ error: "invalid_arguments" }, { status: 400 });
    }

    const pkg = await db.mcpPackage.findUnique({ where: { name } });
    if (!pkg) return NextResponse.json({ error: "not_found", name }, { status: 404 });

    const result = await getOrchestrator().callTool(pkg.name, tool, args, { callerAgent });
    return NextResponse.json({ ok: true, tool, result });
  } catch (error) {
    console.error("[/api/mcp/[name]/call POST]", error);
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "MCP call failed" },
      { status: 502 },
    );
  }
}
