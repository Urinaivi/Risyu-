// 画面に表示されない入力（パスフレーズ用）と、普通の1行入力。自動テストでは、パイプで渡された行を順に使う。
import { stdin, stdout } from "node:process";

let piped: string[] | null = null;
async function pipedLines(): Promise<string[]> {
  if (!piped) {
    const chunks: Buffer[] = [];
    for await (const c of stdin) chunks.push(c as Buffer);
    piped = Buffer.concat(chunks).toString("utf8").split(/\r?\n/);
  }
  return piped;
}

export async function readLine(prompt: string, hidden = false): Promise<string> {
  if (!stdin.isTTY) return (await pipedLines()).shift() ?? "";
  stdout.write(prompt);
  if (!hidden) {
    stdin.setEncoding("utf8");
    stdin.resume();
    return new Promise((resolve) =>
      stdin.once("data", (d: string) => {
        stdin.pause();
        resolve(String(d).replace(/\r?\n$/, ""));
      }),
    );
  }
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolve) => {
    let value = "";
    const onData = (ch: string) => {
      for (const c of ch) {
        if (c === "\r" || c === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          stdout.write("\n");
          return resolve(value);
        }
        if (c === "\u0003") process.exit(130);
        if (c === "\u007f" || c === "\b") value = [...value].slice(0, -1).join("");
        else value += c;
      }
    };
    stdin.on("data", onData);
  });
}
