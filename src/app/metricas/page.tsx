import { AppHeader } from "@/components/AppHeader";
import { MetricsDashboard } from "@/components/MetricsDashboard";
import { requirePageUser } from "@/lib/session";

export const metadata = { title: "Métricas · Team Tasks" };

export default async function MetricsPage() {
  const user = await requirePageUser({ role: "LEADER" });
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader user={user} />
      <MetricsDashboard />
    </div>
  );
}
