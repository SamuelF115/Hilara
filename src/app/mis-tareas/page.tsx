import { AppHeader } from "@/components/AppHeader";
import { MyTasks } from "@/components/MyTasks";
import { requirePageUser } from "@/lib/session";

export const metadata = { title: "Mis tareas · Team Tasks" };

export default async function MyTasksPage() {
  const user = await requirePageUser();
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader user={user} />
      <MyTasks me={user} />
    </div>
  );
}
