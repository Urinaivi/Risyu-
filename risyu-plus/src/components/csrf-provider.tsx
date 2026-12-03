"use client";
import { useEffect } from "react";
import { setCsrfToken } from "@/lib/api-client";

export function CsrfProvider({ token, children }: { token: string; children: React.ReactNode }) {
  useEffect(() => { setCsrfToken(token); }, [token]);
  return children;
}
