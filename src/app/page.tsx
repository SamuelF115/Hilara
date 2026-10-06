import { AppHeader } from "@/components/AppHeader";
import { Board } from "@/components/Board";
import { requirePageUser } from "@/lib/session";

export default async function Home() {
  const user = await requirePageUser({ role: "LEADER" });
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader user={user} />
      <Board me={user} />
    </div>
  );
}
