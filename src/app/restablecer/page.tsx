import { AuthCard, ResetPasswordForm } from "@/components/AuthForms";
import { findReset } from "@/lib/resets";

export const dynamic = "force-dynamic";
export const metadata = { title: "Crear contraseña · Team Tasks" };

export default async function ResetPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { token = "" } = await searchParams;
  const r = await findReset(token);
  if (!r)
    return (
      <AuthCard title="Enlace no válido" subtitle="El enlace ya se usó, venció o está incompleto.">
        <a href="/olvide-clave" className="block w-full rounded-md bg-indigo-600 px-3 py-2 text-center text-sm font-medium text-white hover:bg-indigo-700">
          Pedir un enlace nuevo
        </a>
        <a href="/login" className="mt-3 block text-center text-xs text-slate-500 hover:text-slate-800">
          Volver a iniciar sesión
        </a>
      </AuthCard>
    );
  return (
    <AuthCard title={`Hola, ${r.name.split(" ")[0]}`} subtitle={`Crea la contraseña para ${r.email}.`}>
      <ResetPasswordForm token={token} user={{ name: r.name, email: r.email }} />
    </AuthCard>
  );
}
