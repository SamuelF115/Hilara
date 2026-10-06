import { AppHeader } from "@/components/AppHeader";
import { AdminPanel } from "@/components/AdminPanel";
import { requirePageUser } from "@/lib/session";

export const metadata = { title: "Administración · Team Tasks" };

export default async function AdminPage() {
  const user = await requirePageUser({ role: "LEADER" });
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader user={user} />
      <AdminPanel me={user} />
    </div>
  );
}
