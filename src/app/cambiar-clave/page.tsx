import { AuthCard, ChangePasswordForm, LogoutLink } from "@/components/AuthForms";
import { requirePageUser } from "@/lib/session";

export const metadata = { title: "Cambiar contraseña · Team Tasks" };

export default async function ChangePasswordPage() {
  const user = await requirePageUser({ allowPendingPassword: true });
  return (
    <AuthCard
      title={user.mustChangePassword ? `Hola, ${user.name.split(" ")[0]}` : "Cambiar contraseña"}
      subtitle={
        user.mustChangePassword
          ? "Estás usando una contraseña temporal. Crea una nueva para continuar."
          : "Elige una contraseña nueva."
      }
    >
      <ChangePasswordForm forced user={{ name: user.name, email: user.email }} />
      <LogoutLink />
    </AuthCard>
  );
}
