import { AppHeader } from "@/components/AppHeader";
import { ProfilePanel } from "@/components/ProfilePanel";
import { requirePageUser } from "@/lib/session";

export const metadata = { title: "Mi perfil · Team Tasks" };

export default async function ProfilePage() {
  const user = await requirePageUser();
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader user={user} />
      <ProfilePanel user={user} />
    </div>
  );
}
