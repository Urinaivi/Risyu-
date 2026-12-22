"use client";
import { useEffect } from "react";
import { playSfx } from "@/lib/sfx";

/** ボタンやリンクをタップしたときの「ぽん」という音（オフにもできる） */
export function SfxProvider() {
  useEffect(() => {
    const on = (e: Event) => {
      const el = (e.target as HTMLElement | null)?.closest?.("button, a, [role=button], [role=switch], summary");
      if (el && !(el as HTMLButtonElement).disabled) playSfx("tap");
    };
    document.addEventListener("click", on, true);
    return () => document.removeEventListener("click", on, true);
  }, []);
  return null;
}
