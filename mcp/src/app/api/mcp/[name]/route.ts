/**
 * GET    /api/mcp/[name]      — full package detail
 * DELETE /api/mcp/[name]      — uninstall
 * PATCH  /api/mcp/[name]      — toggle enabled / update
 */

import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { getOrchestrator } from "@/lib/mcp/runtime";

const prisma = new PrismaClient();

type RouteContext = { params: Promise<{ name: string }> };

export async function GET(_req: NextRequest, { params }: RouteContext) {
  const { name } = await params;
  const pkg = await prisma.mcpPackage.findUnique({
    where: { name },
    include: {
      tools: { orderBy: { callCount: "desc" } },
      _count: { select: { installs: true, calls: true, ragSignals: true } },
    },
  });
  if (!pkg) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const orch = getOrchestrator();
  const running = orch.listRunning().find((r) => r.name === name);

  return NextResponse.json({
    ...pkg,
    tags: JSON.parse(pkg.tags),
    args: JSON.parse(pkg.args),
    envSchema: JSON.parse(pkg.envSchema),
    capabilities: JSON.parse(pkg.capabilities),
    manifest: JSON.parse(pkg.manifestJson),
    runtime: running ?? null,
  });
}

export async function DELETE(_req: NextRequest, { params }: RouteContext) {
  const { name } = await params;
  const orch = getOrchestrator();
  await orch.uninstall(name);
  return NextResponse.json({ ok: true });
}

export async function PATCH(req: NextRequest, { params }: RouteContext) {
  const { name } = await params;
  const body = await req.json() as {
    enabled?: boolean;
    featured?: boolean;
    verified?: boolean;
  };

  const pkg = await prisma.mcpPackage.findUnique({ where: { name }, select: { id: true, name: true } });
  if (!pkg) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const updates: { featured?: boolean; verified?: boolean } = {};
  if (typeof body.featured === "boolean") updates.featured = body.featured;
  if (typeof body.verified === "boolean") updates.verified = body.verified;
  if (Object.keys(updates).length) {
    await prisma.mcpPackage.update({ where: { id: pkg.id }, data: updates });
  }
  if (typeof body.enabled === "boolean") {
    await prisma.mcpInstall.updateMany({
      where: { packageId: pkg.id },
      data: { enabled: body.enabled },
    });
  }

  return NextResponse.json({ ok: true, pkg });
}