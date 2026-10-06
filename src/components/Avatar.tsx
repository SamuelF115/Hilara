import type { User } from "@/lib/types";

export function Avatar({ user, size = 24 }: { user: User | null; size?: number }) {
  if (!user) {
    return (
      <span
        title="Sin asignar"
        className="inline-flex items-center justify-center rounded-full border border-dashed border-slate-300 text-slate-400"
        style={{ width: size, height: size, fontSize: size * 0.45 }}
      >
        ?
      </span>
    );
  }
  if (user.avatarUpdatedAt) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`/api/users/${user.id}/avatar?v=${new Date(user.avatarUpdatedAt).getTime()}`}
        alt=""
        title={user.name}
        width={size}
        height={size}
        className="inline-block shrink-0 rounded-full object-cover"
        style={{ width: size, height: size, background: user.color }}
      />
    );
  }
  const initials = user.name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  return (
    <span
      title={user.name}
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.42, background: user.color }}
    >
      {initials}
    </span>
  );
}
