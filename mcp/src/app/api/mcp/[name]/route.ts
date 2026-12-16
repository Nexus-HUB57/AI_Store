/**
 * GET /api/mcp/[name]    — package detail and runtime status
 * DELETE /api/mcp/[name] — remove installs and stop its process
 * PATCH /api/mcp/[name]  — update catalog flags
 */
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrchestrator } from "@/lib/mcp/runtime";

type RouteContext = { params: Promise<{ name: string }> };

export async function GET(_req: NextRequest, { params }: RouteContext) {
  try {
    const { name } = await params;
    const pkg = await db.mcpPackage.findUnique({
      where: { name },
      include: {
        tools: { orderBy: { callCount: "desc" } },
        _count: { select: { installs: true, calls: true, ragSignals: true } },
      },
    });
    if (!pkg) return NextResponse.json({ error: "not_found" }, { status: 404 });

    const running = getOrchestrator().listRunning().find((item) => item.name === name);
    const parseJson = (value: string, fallback: unknown) => {
      try { return JSON.parse(value); } catch { return fallback; }
    };

    return NextResponse.json({
      ...pkg,
      tags: parseJson(pkg.tags, []),
      args: parseJson(pkg.args, []),
      envSchema: parseJson(pkg.envSchema, {}),
      capabilities: parseJson(pkg.capabilities, {}),
      manifest: parseJson(pkg.manifestJson, {}),
      runtime: running ?? null,
    });
  } catch (error) {
    console.error("[/api/mcp/[name] GET]", error);
    return NextResponse.json({ error: "Failed to get MCP package" }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: RouteContext) {
  try {
    const { name } = await params;
    const pkg = await db.mcpPackage.findUnique({ where: { name } });
    if (!pkg) return NextResponse.json({ error: "not_found" }, { status: 404 });

    await db.mcpInstall.deleteMany({ where: { packageId: pkg.id } });
    await getOrchestrator().stop(name);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[/api/mcp/[name] DELETE]", error);
    return NextResponse.json({ error: "Failed to remove MCP installs" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, { params }: RouteContext) {
  try {
    const { name } = await params;
    const body = await req.json();
    const data: { featured?: boolean; verified?: boolean } = {};
    if (typeof body?.featured === "boolean") data.featured = body.featured;
    if (typeof body?.verified === "boolean") data.verified = body.verified;
    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: "no_valid_fields" }, { status: 400 });
    }

    const pkg = await db.mcpPackage.update({ where: { name }, data });
    return NextResponse.json({ ok: true, pkg: { id: pkg.id, name: pkg.name } });
  } catch (error) {
    console.error("[/api/mcp/[name] PATCH]", error);
    return NextResponse.json({ error: "Failed to update MCP package" }, { status: 500 });
  }
}
