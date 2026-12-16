/**
 * GET /api/mcp/health — orchestrator health snapshot
 *
 *   {
 *     running: McpHandleSummary[],
 *     uptimeMs: number,
 *     totalCalls: number,
 *     healthy: boolean
 *   }
 */

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrchestrator } from "@/lib/mcp/runtime";

export async function GET() {
  const orch = getOrchestrator();
  const running = orch.listRunning();
  const expected = await db.mcpPackage.count();
  const healthy = expected > 0 && running.length === expected && running.every((r) => r.status === "ready");
  return NextResponse.json({
    running,
    count: running.length,
    expected,
    uptimeMs: process.uptime() * 1000,
    healthy,
  });
}