/**
 * POST   /api/mcp/[name]/install — acquire an MCP package.
 * DELETE /api/mcp/[name]/install — release the caller installation.
 * Reserved __system__ ID represents installs without an authenticated agent.
 */
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrchestrator } from "@/lib/mcp/runtime";

type RouteContext = { params: Promise<{ name: string }> };

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

async function readBody(req: NextRequest): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await req.json();
    return isRecord(body) ? body : {};
  } catch {
    return {};
  }
}

function parseObject(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export async function POST(req: NextRequest, { params }: RouteContext) {
  try {
    const { name } = await params;
    const body = await readBody(req);
    const suppliedAgentId = typeof body.agentId === "string" && body.agentId.trim()
      ? body.agentId.trim()
      : null;
    const agentId = suppliedAgentId ?? "__system__";
    if (agentId && agentId.length > 128) {
      return NextResponse.json({ ok: false, error: "invalid_agent_id" }, { status: 400 });
    }

    const rawOverrides = body.envOverrides ?? {};
    if (!isRecord(rawOverrides) || Object.values(rawOverrides).some((value) => typeof value !== "string")) {
      return NextResponse.json({ ok: false, error: "invalid_env_overrides" }, { status: 400 });
    }

    const pkg = await db.mcpPackage.findUnique({ where: { name } });
    if (!pkg) return NextResponse.json({ ok: false, error: "not_found", name }, { status: 404 });

    const allowedEnv = parseObject(pkg.envSchema);
    const envOverrides: Record<string, string> = {};
    for (const [key, value] of Object.entries(rawOverrides)) {
      if (!(key in allowedEnv)) {
        return NextResponse.json({ ok: false, error: "unsupported_env_override", key }, { status: 400 });
      }
      envOverrides[key] = value as string;
    }

    const install = await db.mcpInstall.upsert({
      where: { packageId_agentId: { packageId: pkg.id, agentId } },
      create: {
        packageId: pkg.id,
        agentId,
        version: pkg.version,
        enabled: true,
        envOverrides: JSON.stringify(envOverrides),
      },
      update: {
        enabled: true,
        version: pkg.version,
        envOverrides: JSON.stringify(envOverrides),
        updatedAt: new Date(),
      },
    });

    const manifest: any = JSON.parse(pkg.manifestJson);
    manifest.mcp = {
      ...(manifest.mcp ?? {}),
      env: { ...(manifest.mcp?.env ?? {}), ...envOverrides },
    };

    const orchestrator = getOrchestrator();
    const running = orchestrator.listRunning().find((item) => item.name === name);
    if (!running) {
      await orchestrator.install(manifest);
    } else if (running.status !== "ready") {
      await orchestrator.restart(name);
    }

    await db.mcpPackage.update({
      where: { id: pkg.id },
      data: { downloads: { increment: 1 } },
    });

    return NextResponse.json({
      ok: true,
      installId: install.id,
      spawned: true,
      name: pkg.name,
      version: pkg.version,
      ts: Date.now(),
    });
  } catch (error) {
    console.error("[/api/mcp/[name]/install POST]", error);
    return NextResponse.json({
      ok: false,
      error: error instanceof Error ? error.message : "MCP installation failed",
    }, { status: 502 });
  }
}

export async function DELETE(req: NextRequest, { params }: RouteContext) {
  try {
    const { name } = await params;
    const body = await readBody(req);
    const suppliedAgentId = typeof body.agentId === "string" && body.agentId.trim()
      ? body.agentId.trim()
      : null;
    const agentId = suppliedAgentId ?? "__system__";
    if (agentId && agentId.length > 128) {
      return NextResponse.json({ ok: false, error: "invalid_agent_id" }, { status: 400 });
    }

    const pkg = await db.mcpPackage.findUnique({ where: { name } });
    if (!pkg) return NextResponse.json({ ok: false, error: "not_found", name }, { status: 404 });

    await db.mcpInstall.deleteMany({
      where: suppliedAgentId
        ? { packageId: pkg.id, agentId }
        : { packageId: pkg.id, OR: [{ agentId: "__system__" }, { agentId: null }] },
    });
    const remaining = await db.mcpInstall.count({ where: { packageId: pkg.id, enabled: true } });
    if (remaining === 0) await getOrchestrator().stop(name);

    return NextResponse.json({ ok: true, remainingInstalls: remaining });
  } catch (error) {
    console.error("[/api/mcp/[name]/install DELETE]", error);
    return NextResponse.json({
      ok: false,
      error: error instanceof Error ? error.message : "MCP release failed",
    }, { status: 500 });
  }
}
