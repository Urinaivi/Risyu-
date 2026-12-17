"use client";
// ガチャ結果の画像を、アプリの中（canvas）で作る。端末のスクリーンショットは使わない。
type Pull = { name: string; rarity: string; imagePath: string | null; isNew: boolean };
const RC: Record<string, string> = { N: "#cfc6d4", R: "#7cc6ea", SR: "#c18af0", SSR: "#ffc94d", SECRET: "#ff6fb0" };

function load(url: string | null): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    if (!url) return res(null);
    const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = url;
  });
}

export async function renderResultImage(themeName: string, pulls: Pull[]): Promise<{ mime: "image/jpeg"; data: string }> {
  const n = pulls.length, cols = n === 1 ? 1 : 5, rows = Math.ceil(n / cols);
  const cw = n === 1 ? 220 : 150, ch = n === 1 ? 320 : 220, gap = 12, pad = 24, head = 80, foot = 30;
  const W = pad * 2 + cols * cw + (cols - 1) * gap, H = head + rows * ch + (rows - 1) * gap + foot + pad;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, W, H); grad.addColorStop(0, "#ffe3ec"); grad.addColorStop(1, "#efe3ff");
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  const font = getComputedStyle(document.body).fontFamily || "sans-serif";
  g.fillStyle = "#b03a63"; g.font = `bold 26px ${font}`; g.textAlign = "center";
  g.fillText(`✨ ${themeName} ✨`, W / 2, 48);
  g.font = `14px ${font}`; g.fillStyle = "#7a5a68";
  g.fillText(`${n === 10 ? "10連" : "1回"}ガチャ  ${new Date().toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}`, W / 2, 68);
  const imgs = await Promise.all(pulls.map((p) => load(p.imagePath)));
  pulls.forEach((p, i) => {
    const x = pad + (i % cols) * (cw + gap), y = head + Math.floor(i / cols) * (ch + gap);
    g.fillStyle = "#ffffff"; g.beginPath(); g.roundRect(x, y, cw, ch, 18); g.fill();
    g.lineWidth = 4; g.strokeStyle = RC[p.rarity] ?? "#ccc"; g.stroke();
    const im = imgs[i];
    if (im) { const box = ch - 70; const k = Math.min(box / im.height, (cw - 8) / im.width); const w = im.width * k, h = im.height * k; g.imageSmoothingEnabled = false; g.drawImage(im, x + (cw - w) / 2, y + 12 + (box - h) / 2, w, h); }
    g.textAlign = "center"; g.fillStyle = RC[p.rarity] ?? "#888"; g.font = `bold 15px ${font}`;
    g.fillText(p.rarity + (p.isNew ? "  NEW" : ""), x + cw / 2, y + ch - 36);
    g.fillStyle = "#4a3340"; g.font = `13px ${font}`; g.fillText(p.name.slice(0, 12), x + cw / 2, y + ch - 14);
  });
  const url = c.toDataURL("image/jpeg", 0.85);
  return { mime: "image/jpeg", data: url.slice(url.indexOf(",") + 1) };
}
