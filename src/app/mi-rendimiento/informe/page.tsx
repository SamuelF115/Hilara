import { ForceLight } from "@/components/ForceLight";
import { MetricsDashboard } from "@/components/MetricsDashboard";
import { requirePageUser } from "@/lib/session";

export const metadata = { title: "Mi rendimiento · Informe · Team Tasks" };

export default async function MyReportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePageUser();
  const sp = await searchParams;
  return (
    <div className="min-h-screen bg-white">
      <ForceLight />
      <MetricsDashboard personal me={user} report={{ days: sp.days ?? "30", userId: "" }} />
    </div>
  );
}
