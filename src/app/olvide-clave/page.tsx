import { AuthCard, ForgotPasswordForm } from "@/components/AuthForms";
import { mailConfig } from "@/lib/mail";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recuperar contraseña · Team Tasks" };

export default function ForgotPage() {
  return (
    <AuthCard title="¿Olvidaste tu contraseña?" subtitle="Escribe el correo de tu cuenta y te enviamos un enlace para crear una nueva.">
      <ForgotPasswordForm mailEnabled={mailConfig().enabled} />
    </AuthCard>
  );
}
