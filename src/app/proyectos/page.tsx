import { AppHeader } from "@/components/AppHeader";
import { ProjectsPage } from "@/components/Projects";
import { requirePageUser } from "@/lib/session";

export const metadata = { title: "Proyectos · Team Tasks" };

export default async function Proyectos() {
  const user = await requirePageUser({ role: "LEADER" });
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader user={user} />
      <ProjectsPage me={{ id: user.id, role: user.role }} />
    </div>
  );
}
