import { ForceLight } from "@/components/ForceLight";
import { MetricsDashboard } from "@/components/MetricsDashboard";
import { requirePageUser } from "@/lib/session";

export const metadata = { title: "Informe de métricas · Team Tasks" };

export default async function MetricsReportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePageUser({ role: "LEADER" });
  const sp = await searchParams;
  return (
    <div className="min-h-screen bg-white">
      <ForceLight />
      <MetricsDashboard report={{ days: sp.days ?? "30", userId: sp.userId ?? "", projectId: sp.projectId ?? "" }} />
    </div>
  );
}
