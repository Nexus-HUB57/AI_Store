/**
 * GET /api/mcp/[name]/tools   — list registered tools
 * POST /api/mcp/[name]/tools  — upsert a discovered tool
 */
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

type RouteContext = { params: Promise<{ name: string }> };

export async function GET(_req: NextRequest, { params }: RouteContext) {
  try {
    const { name } = await params;
    const pkg = await db.mcpPackage.findUnique({
      where: { name },
      include: { tools: { orderBy: { callCount: "desc" } } },
    });
    if (!pkg) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ tools: pkg.tools });
  } catch (error) {
    console.error("[/api/mcp/[name]/tools GET]", error);
    return NextResponse.json({ error: "Failed to list MCP tools" }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  try {
    const { name } = await params;
    const body = await req.json();
    if (typeof body?.name !== "string" || !body.name.trim()) {
      return NextResponse.json({ error: "missing_tool_name" }, { status: 400 });
    }

    const pkg = await db.mcpPackage.findUnique({ where: { name } });
    if (!pkg) return NextResponse.json({ error: "not_found" }, { status: 404 });

    const tool = await db.mcpTool.upsert({
      where: { packageId_name: { packageId: pkg.id, name: body.name } },
      create: {
        packageId: pkg.id,
        name: body.name,
        description: body.description ?? "",
        category: body.category ?? "",
        inputSchema: JSON.stringify(body.inputSchema ?? {}),
      },
      update: {
        description: body.description ?? "",
        category: body.category ?? "",
        inputSchema: JSON.stringify(body.inputSchema ?? {}),
        updatedAt: new Date(),
      },
    });
    return NextResponse.json({ ok: true, tool });
  } catch (error) {
    console.error("[/api/mcp/[name]/tools POST]", error);
    return NextResponse.json({ error: "Failed to register MCP tool" }, { status: 500 });
  }
}
