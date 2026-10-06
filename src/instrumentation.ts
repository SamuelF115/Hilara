/** Se ejecuta una vez al arrancar el servidor: tareas programadas (correo, recordatorios, resumen semanal). */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startJobs } = await import("./lib/jobs");
    startJobs();
  }
}
