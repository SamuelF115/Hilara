import { redirect } from "next/navigation";
import { AuthCard, LoginForm } from "@/components/AuthForms";
import { getSessionUser, hasAnyAccount } from "@/lib/auth";
import { homeFor } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata = { title: "Iniciar sesión · Team Tasks" };

export default async function LoginPage() {
  const user = await getSessionUser();
  if (user) redirect(user.mustChangePassword ? "/cambiar-clave" : homeFor(user));
  if (!(await hasAnyAccount())) redirect("/setup");
  return (
    <AuthCard title="Iniciar sesión" subtitle="Entra con el email y la contraseña que te dio tu líder.">
      <LoginForm />
    </AuthCard>
  );
}
