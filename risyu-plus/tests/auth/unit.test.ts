import { describe, expect, it } from "vitest";
import { checkPasswordPolicy, hashSecret, verifySecret } from "@/server/auth/password";
import { generateInviteCode, generateRecoveryKey, isPlausibleInviteCode, isPlausibleRecoveryKey, normalizeCode } from "@/server/auth/codes";

describe("パスワード", () => {
  it("Argon2id で保存され、正しい値だけ照合に通る", async () => {
    const h = await hashSecret("correct horse battery");
    expect(h.startsWith("$argon2id$")).toBe(true);
    expect(h).not.toContain("correct horse");
    expect(await verifySecret("correct horse battery", h)).toBe(true);
    expect(await verifySecret("wrong", h)).toBe(false);
  });
  it("方針：10〜128文字、よくある値・同一文字・ニックネーム一致は不可", () => {
    expect(checkPasswordPolicy("short")).not.toBeNull();
    expect(checkPasswordPolicy("a".repeat(129))).not.toBeNull();
    expect(checkPasswordPolicy("password123")).not.toBeNull();
    expect(checkPasswordPolicy("zzzzzzzzzz")).not.toBeNull();
    expect(checkPasswordPolicy("りなりなりなりなりな", "りなりなりなりなりな")).not.toBeNull();
    expect(checkPasswordPolicy("あいうえおかきくけこ")).toBeNull();
    expect(checkPasswordPolicy("x7#Qm2!vLp")).toBeNull();
  });
});

describe("コード", () => {
  it("復旧キーと招待コードの形式・正規化", () => {
    const k = generateRecoveryKey();
    const c = generateInviteCode();
    expect(k).toMatch(/^([0-9A-Z]{4}-){4}[0-9A-Z]{4}$/);
    expect(isPlausibleRecoveryKey(normalizeCode(k))).toBe(true);
    expect(isPlausibleInviteCode(normalizeCode(c))).toBe(true);
    expect(normalizeCode(k.toLowerCase())).toBe(normalizeCode(k));
    expect(normalizeCode("o1il-0")).toBe("01110" + "");
  });
});
