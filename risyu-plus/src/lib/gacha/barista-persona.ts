// バリスタEveryday：お客さんの「性格」と「口癖（語尾）」。しゃべり方の部品（画面には出さず、サーバーで文章を組み立てる）
// 管理画面で選ぶ一覧だけ、画面と共有する

export const PERSONAS = [
  { id: "kind", label: "やさしい" }, { id: "aneki", label: "アネキ" }, { id: "cool", label: "クール" }, { id: "genki", label: "げんき" },
  { id: "shy", label: "おくびょう" }, { id: "elder", label: "おじいさん・おばあさん" }, { id: "ojou", label: "おじょうさま" },
  { id: "boy", label: "ぶっきらぼう" }, { id: "dreamy", label: "ふんわり" }, { id: "tsun", label: "ツンデレ" },
] as const;
export type PersonaId = (typeof PERSONAS)[number]["id"];
export const PERSONA_IDS = PERSONAS.map((p) => p.id) as PersonaId[];
