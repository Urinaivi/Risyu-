// ふたり麻雀：画面とサーバーでやりとりする型（画面側は、ここだけを読み込む）
import type { MjConfig } from "./mahjong";

export type MjHandResult = {
  kind: "tsumo" | "ron" | "draw";
  winner: 0 | 1 | null;
  yaku: { name: string; han: number }[];
  han: number; fu: number; label: string; yakuman: number;
  delta: [number, number];
  hands: [number[], number[]];
  winTile: number | null;
  dora: number[]; ura: number[];
  tenpai: [boolean, boolean];
};
export type MjView = {
  id: string; version: number;
  status: "waiting" | "playing" | "done" | "cancelled";
  me: 0 | 1; names: [string, string];
  phase: "discard" | "ron" | "result" | null;
  turn: 0 | 1 | null; dealer: 0 | 1; handNo: number; hands: number;
  points: [number, number]; pot: number;
  myHand: number[]; myDrawn: number | null; oppCount: number; oppDrawn: boolean;
  discards: [{ t: number; riichi: boolean }[], { t: number; riichi: boolean }[]];
  riichi: [boolean, boolean];
  dora: number[]; wallLeft: number;
  canTsumo: boolean; canRon: boolean; furiten: boolean;
  riichiTiles: number[];
  discardWaits: { tile: number; waits: number[] }[];
  waits: number[];
  last: { seat: 0 | 1; tile: number } | null;
  result: MjHandResult | null; final: boolean; ready: [boolean, boolean];
  winner: 0 | 1 | "tie" | null; tickets: [number, number];
  canAbandon: boolean;
};
export type MjCfgPublic = Pick<MjConfig, "maxGames" | "playTickets" | "winTickets" | "hands" | "startPoints" | "handSize" | "riichiStick" | "dora" | "uraDora" | "redDora" | "yakumanOn" | "renchan" | "tobi"> & { tileCount: number; yakuOn: string[] };
export type MjState = {
  cfg: MjCfgPublic; left: number; partner: string | null; game: MjView | null;
  stats: { plays: number; wins: number };
};
