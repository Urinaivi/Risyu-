"use client";
import { createContext, useContext } from "react";

export type Person = { id: string; nickname: string; role: "admin" | "member"; avatarV: string | null };
const Ctx = createContext<{ people: Person[]; meId: string }>({ people: [], meId: "" });

export function PeopleProvider({ people, meId, children }: { people: Person[]; meId: string; children: React.ReactNode }) {
  return <Ctx.Provider value={{ people, meId }}>{children}</Ctx.Provider>;
}

export function usePeople() {
  const { people, meId } = useContext(Ctx);
  return {
    me: people.find((p) => p.id === meId) ?? null,
    partner: people.find((p) => p.id !== meId) ?? null,
    byName: (name: string | null | undefined) => (name ? people.find((p) => p.nickname === name) ?? null : null),
  };
}

const SIZE = { xs: "h-5 w-5 text-[10px]", sm: "h-6 w-6 text-xs", md: "h-9 w-9 text-sm", lg: "h-16 w-16 text-2xl" } as const;

/** 丸いアイコン。画像がない人は、名前の1文字 */
export function Avatar({ person, size = "sm" }: { person: Person | null; size?: keyof typeof SIZE }) {
  const cls = `inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent-soft font-semibold text-primary ring-2 ring-surface ${SIZE[size]}`;
  if (person?.avatarV) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={`/api/users/${person.id}/avatar?v=${person.avatarV}`} alt="" width={64} height={64} className={`${cls} object-cover`} />;
  }
  return <span aria-hidden="true" className={cls}>{[...(person?.nickname ?? "?")][0]}</span>;
}

/** アイコン＋名前。名前から二人のどちらかを探す（見つからなければ文字だけ） */
export function Who({ name, size = "sm" }: { name: string | null | undefined; size?: keyof typeof SIZE }) {
  const { byName } = usePeople();
  const p = byName(name);
  return (
    <span className="inline-flex items-center gap-1.5 align-middle">
      {p && <Avatar person={p} size={size} />}
      <span>{name}</span>
    </span>
  );
}
