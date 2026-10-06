/**
 * Política de contraseñas (se usa en el servidor y en los formularios).
 *  - mínimo 8 caracteres
 *  - al menos una letra y un número
 *  - no puede ser una contraseña común
 *  - no puede contener tu nombre ni la parte de tu correo antes de la @
 */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

// Las más usadas (filtraciones públicas + variantes en español). Se comparan sin mayúsculas ni tildes.
const COMMON = new Set(
  `123456 1234567 12345678 123456789 1234567890 12345678910 0123456789 987654321 0987654321 11111111 00000000 88888888 12341234
  password password1 password12 password123 passw0rd p4ssw0rd contraseña contrasena contrasena1 contrasena123 clave123 clave1234
  qwerty qwerty1 qwerty12 qwerty123 qwertyuiop asdfghjkl asdf1234 zxcvbnm1 1q2w3e4r 1q2w3e4r5t 1qaz2wsx qazwsx123 abc12345
  abcd1234 abcdef12 a1b2c3d4 aa123456 iloveyou iloveyou1 teamo123 teamo1234 tequiero1 welcome1 welcome123 bienvenido1 admin123
  admin1234 administrador1 root1234 letmein1 monkey12 dragon12 sunshine1 princess1 football1 futbol123 baseball1 superman1
  batman123 master12 shadow12 michael1 charlie1 jennifer1 jordan23 colombia1 colombia123 bogota123 medellin1 america1 mexico123
  argentina1 brasil123 españa123 espana123 hola1234 hola12345 holamundo1 usuario1 usuario123 user1234 test1234 prueba123 prueba1234
  temporal1 temporal123 cambiame1 cambiar123 changeme1 secret12 secreto1 mipassword1 miclave123 teamtasks1 teamtasks123 hilara123 hilara1234 tareas123
  equipo123 empresa123 trabajo123 oficina123 junio2026 enero2026 octubre2026 verano2026 abc123456 aaaaaaa1 qwe12345 zaq12wsx
  q1w2e3r4 pokemon1 naruto123 starwars1 computer1 internet1 samsung1 iphone123 google123 facebook1 whatsapp1 netflix1`
    .split(/\s+/)
    .filter(Boolean),
);

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

export type PasswordContext = { name?: string | null; email?: string | null };
export type PasswordCheck = { ok: boolean; rules: { id: string; label: string; ok: boolean }[]; error: string | null };

/** Revisa la contraseña y devuelve cada regla (para mostrarlas en vivo) y el primer error. */
export function checkPassword(pw: string, ctx: PasswordContext = {}): PasswordCheck {
  const p = norm(pw);
  // palabras del nombre y del correo de 3 o más letras
  const personal = [
    ...norm(ctx.name ?? "").split(/[^a-z0-9]+/),
    ...norm((ctx.email ?? "").split("@")[0]).split(/[^a-z0-9]+/),
    norm((ctx.email ?? "").split("@")[0]),
  ].filter((w) => w.length >= 3);
  const stripped = p.replace(/[^a-z0-9ñ]/g, "");
  const repeated = /^(.)\1+$/.test(p) || /^(.{1,3})\1+$/.test(p);
  const sequential = "abcdefghijklmnopqrstuvwxyz0123456789".includes(p) || "9876543210".includes(p);

  const rules = [
    { id: "len", label: `Al menos ${PASSWORD_MIN} caracteres`, ok: pw.length >= PASSWORD_MIN && pw.length <= PASSWORD_MAX },
    { id: "mix", label: "Letras y números", ok: /\p{L}/u.test(pw) && /\d/.test(pw) },
    {
      id: "common",
      label: "Que no sea una contraseña común",
      ok: pw.length > 0 && !COMMON.has(p) && !COMMON.has(stripped) && !repeated && !sequential,
    },
    { id: "personal", label: "Que no tenga tu nombre ni tu correo", ok: pw.length > 0 && !personal.some((w) => p.includes(w)) },
  ];
  const fail = rules.find((r) => !r.ok);
  const messages: Record<string, string> = {
    len:
      pw.length > PASSWORD_MAX
        ? "Contraseña demasiado larga"
        : `La contraseña debe tener al menos ${PASSWORD_MIN} caracteres`,
    mix: "La contraseña debe tener letras y números",
    common: "Esa contraseña es muy común y fácil de adivinar: elige otra",
    personal: "La contraseña no puede contener tu nombre ni tu correo",
  };
  return { ok: !fail, rules, error: fail ? messages[fail.id] : null };
}
