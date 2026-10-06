import { redirect } from "next/navigation";
import { AuthCard, SetupForm } from "@/components/AuthForms";
import { hasAnyAccount } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata = { title: "Configuración inicial · Team Tasks" };

export default async function SetupPage() {
  if (await hasAnyAccount()) redirect("/login");
  return (
    <AuthCard
      title="Configuración inicial"
      subtitle="Crea la primera cuenta de líder. Después podrás dar de alta al resto del equipo desde Administración."
    >
      <SetupForm />
    </AuthCard>
  );
}
