import { AppHeader } from "@/components/AppHeader";
import { MetricsDashboard } from "@/components/MetricsDashboard";
import { requirePageUser } from "@/lib/session";

export const metadata = { title: "Mi rendimiento · Team Tasks" };

export default async function MyPerformancePage() {
  const user = await requirePageUser();
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader user={user} />
      <MetricsDashboard personal me={user} />
    </div>
  );
}
