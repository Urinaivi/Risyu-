"use client";
import { useEffect } from "react";
import { setCsrfToken } from "@/lib/api-client";

export function CsrfProvider({ token, children }: { token: string; children: React.ReactNode }) {
  // 子の部品が最初の通信を出す前に、トークンを入れておく（子の effect は親の effect より先に動くため、effect だけだと直接開いた画面の最初の送信が弾かれる）
  setCsrfToken(token);
  useEffect(() => { setCsrfToken(token); }, [token]);
  return children;
}
