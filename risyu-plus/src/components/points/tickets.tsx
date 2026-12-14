"use client";
import { useCallback, useEffect, useState } from "react";
import { Button, Card, ConfirmButton, ErrorText, Field, Modal, inputClass } from "@/components/ui";
import { callApi } from "@/lib/api-client";
import { todayJst } from "@/components/money/use-money";

export type Ticket = {
  id: string; name: string; description: string; cost: number; status: "unused" | "requested" | "used" | "cancelled";
  acquiredAt: string; usedOn: string | null; usedAt: string | null;
  request: { id: string; desiredOn: string; requestedAt: string } | null;
};
type CatalogItem = { id: string; name: string; description: string; cost: number };

export const pt = (n: number) => `${n.toLocaleString("ja-JP")}ポイント`;
const mdw = (d: string) => { const [y, m, dd] = d.split("-").map(Number); return `${m}/${dd}（${"日月火水木金土"[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]}）`; };
export const fmtTime = (iso: string) => new Date(iso).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

// ---------- チケットの詳細・使用申請・取り消し ----------
function TicketDetail({ ticket, onChanged, onClose }: { ticket: Ticket; onChanged: (msg: string) => void; onClose: () => void }) {
  const [date, setDate] = useState(todayJst());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(path: string, body: unknown, msg: string) {
    if (busy) return;
    setBusy(true); setError(null);
    const r = await callApi("POST", `/api/points/tickets/${ticket.id}/${path}`, body);
    setBusy(false);
    if (r.ok) { onChanged(msg); onClose(); } else setError(r.message);
  }
  return (
    <div className="flex flex-col gap-3">
      <ErrorText message={error} />
      <div className="rounded-2xl bg-accent-soft p-4">
        <p className="text-lg font-bold text-primary">{ticket.name}</p>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm">{ticket.description}</p>
        <p className="mt-2 text-xs text-muted">交換したポイント：{pt(ticket.cost)}</p>
      </div>
      {ticket.status === "used" && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted">使用日</dt><dd className="font-semibold">{ticket.usedOn ? mdw(ticket.usedOn) : ""}</dd>
          <dt className="text-muted">承認</dt><dd>{ticket.usedAt ? fmtTime(ticket.usedAt) : ""}</dd>
        </dl>
      )}
      {ticket.status === "requested" && ticket.request && (
        <>
          <p className="rounded-2xl border border-border bg-field p-3 text-sm">相手の承認を待っています。<br />使用希望日：<b>{mdw(ticket.request.desiredOn)}</b>（{fmtTime(ticket.request.requestedAt)}に申請）</p>
          <Button type="button" variant="ghost" busy={busy} onClick={() => run("withdraw", {}, "申請を取り下げました")}>申請を取り下げる（日付を選び直す）</Button>
        </>
      )}
      {ticket.status === "unused" && (
        <form onSubmit={(e) => { e.preventDefault(); void run("request", { desiredOn: date }, "使用の申請を送りました"); }} className="flex flex-col gap-2">
          <Field label="使いたい日"><input name="desiredOn" type="date" className={inputClass} value={date} min={todayJst()} required onChange={(e) => setDate(e.target.value)} /></Field>
          <Button type="submit" busy={busy}>この日に使いたいと申請する</Button>
        </form>
      )}
      {(ticket.status === "unused" || ticket.status === "requested") && (
        <ConfirmButton label="交換を取り消す" confirmLabel="取り消してポイントを戻す" busy={busy}
          message={`「${ticket.name}」の交換を取り消して、${pt(ticket.cost)}を全額戻します。このチケットは使えなくなります。`}
          onConfirm={() => run("cancel", {}, `交換を取り消して、${pt(ticket.cost)}を戻しました`)} />
      )}
    </div>
  );
}

// ---------- ご褒美案の申請 ----------
function ProposalForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const t = amount.replace(/[,\s]/g, "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
    if (t !== "" && !/^\d{1,8}$/.test(t)) { setError("金額は数字（円）で入力してください"); return; }
    setBusy(true); setError(null);
    const r = await callApi("POST", "/api/points/proposals", { name, description: desc, amount: t === "" ? null : Number(t) });
    setBusy(false);
    if (r.ok) onDone(); else setError(r.message);
  }
  return (
    <form onSubmit={submit}>
      <ErrorText message={error} />
      <Field label="ご褒美券の名前（30文字まで）"><input name="name" className={inputClass} value={name} maxLength={30} required onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="ご褒美の内容（300文字まで）"><textarea name="description" rows={4} className={inputClass} value={desc} maxLength={300} required onChange={(e) => setDesc(e.target.value)} /></Field>
      <Field label="かかる金額（円・任意）" hint="お金がかかる場合だけ入れてください"><input name="amount" inputMode="numeric" className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      <p className="mb-3 text-xs text-muted">管理者が内容を確認して、必要なポイントを決めて公開します。</p>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>キャンセル</Button>
        <Button type="submit" busy={busy}>申請する</Button>
      </div>
    </form>
  );
}

// ---------- ご褒美券モーダル（3タブ） ----------
const TABS = [["mine", "Myご褒美券"], ["issue", "ご褒美券発行"], ["used", "引き換え済み"]] as const;
type Tab = (typeof TABS)[number][0];

export function TicketsModal({ open, onClose, points, onChanged }: { open: boolean; onClose: () => void; points: number; onChanged: (msg: string) => void }) {
  return <Modal open={open} onClose={onClose} title="ご褒美券">{open && <TicketsBody points={points} onChanged={onChanged} />}</Modal>;
}

function TicketsBody({ points, onChanged }: { points: number; onChanged: (msg: string) => void }) {
  const [tab, setTab] = useState<Tab>("mine");
  const [mine, setMine] = useState<Ticket[] | null>(null);
  const [used, setUsed] = useState<Ticket[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [detail, setDetail] = useState<Ticket | null>(null);
  const [exchangeItem, setExchangeItem] = useState<CatalogItem | null>(null);
  const [proposal, setProposal] = useState(false);
  const balance = points; // 交換・取り消しのたびに、親が最新のポイントを渡し直す

  const load = useCallback(async () => {
    const [t, c] = await Promise.all([callApi<{ mine: Ticket[]; used: Ticket[] }>("GET", "/api/points/tickets"), callApi<{ items: CatalogItem[] }>("GET", "/api/points/catalog")]);
    if (t.ok) { setMine(t.data.mine); setUsed(t.data.used); } else setError(t.message);
    if (c.ok) setCatalog(c.data.items); else setError(c.message);
  }, []);
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);

  const changed = (msg: string) => { setInfo(msg); void load(); onChanged(msg); };

  return (
    <div className="flex flex-col gap-3">
      <p className="rounded-2xl bg-accent-soft p-2.5 text-center text-sm">いまのポイント <b className="text-primary">{pt(balance)}</b></p>
      <div role="tablist" aria-label="ご褒美券" className="grid grid-cols-3 gap-1 rounded-full bg-field p-1">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setInfo(null); }}
            className={`min-h-11 rounded-full px-1 text-xs font-bold ${tab === k ? "bg-surface text-primary shadow-sm" : "text-muted"}`}>{label}</button>
        ))}
      </div>
      <ErrorText message={error} />
      {info && <p role="status" className="rounded-2xl bg-accent-soft px-3 py-2 text-sm font-semibold">{info}</p>}

      {tab === "mine" && (mine === null ? <p className="text-sm text-muted">読み込み中…</p> : mine.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">交換したご褒美券は、まだありません。<br />「ご褒美券発行」から、ポイントと交換できます</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {mine.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => setDetail(t)} className="w-full rounded-3xl border border-border bg-surface p-4 text-left shadow-sm">
                <span className="flex items-center justify-between gap-2">
                  <b className="text-primary">{t.name}</b>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${t.status === "requested" ? "bg-accent text-primary-text" : "bg-accent-soft text-primary"}`}>
                    {t.status === "requested" ? "申請中" : "未使用"}
                  </span>
                </span>
                <span className="mt-1 block line-clamp-2 break-words text-sm">{t.description}</span>
                {t.request && <span className="mt-1 block text-xs text-muted">使用希望日：{mdw(t.request.desiredOn)}・承認待ち</span>}
              </button>
            </li>
          ))}
        </ul>
      ))}

      {tab === "issue" && (
        <div className="flex flex-col gap-2">
          {catalog.map((c) => (
            <div key={c.id} className="rounded-3xl border border-border bg-surface p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2"><b className="text-primary">{c.name}</b><b>{pt(c.cost)}</b></div>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm">{c.description}</p>
              <div className="mt-3">
                <Button type="button" variant={balance >= c.cost ? "primary" : "ghost"} onClick={() => { setError(null); setExchangeItem(c); }}>
                  {balance >= c.cost ? "交換する" : `あと${pt(c.cost - balance)}`}
                </Button>
              </div>
            </div>
          ))}
          {catalog.length === 0 && <p className="py-4 text-center text-sm text-muted">いま交換できるご褒美券はありません</p>}
          <Button type="button" variant="ghost" onClick={() => setProposal(true)}>✨ ご褒美案を申請する</Button>
        </div>
      )}

      {tab === "used" && (used.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">使用済みのご褒美券は、まだありません</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {used.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => setDetail(t)} className="w-full rounded-3xl border border-border bg-field p-4 text-left">
                <span className="flex items-center justify-between gap-2"><b>{t.name}</b><span className="text-xs text-muted">{t.usedOn ? mdw(t.usedOn) : ""}に使用</span></span>
                <span className="mt-1 block line-clamp-2 break-words text-sm">{t.description}</span>
              </button>
            </li>
          ))}
        </ul>
      ))}

      <Modal open={detail !== null} onClose={() => setDetail(null)} title="チケットの詳細">
        {detail && <TicketDetail ticket={detail} onClose={() => setDetail(null)} onChanged={changed} />}
      </Modal>
      <Modal open={exchangeItem !== null} onClose={() => setExchangeItem(null)} title="ご褒美券と交換">
        {exchangeItem && <ExchangeConfirm item={exchangeItem} balance={balance} onClose={() => setExchangeItem(null)}
          onDone={(msg) => { setTab("mine"); changed(msg); }} />}
      </Modal>
      <Modal open={proposal} onClose={() => setProposal(false)} title="ご褒美案の申請">
        {proposal && <ProposalForm onCancel={() => setProposal(false)} onDone={() => { setProposal(false); setTab("issue"); changed("ご褒美案を申請しました。管理者の承認をお待ちください"); }} />}
      </Modal>
    </div>
  );
}

function ExchangeConfirm({ item, balance, onClose, onDone }: { item: CatalogItem; balance: number; onClose: () => void; onDone: (msg: string) => void }) {
  // 同じ交換を2回送ってしまっても、1枚だけになるように、この画面ごとに番号を1つ決めておく
  const [requestId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    if (busy) return;
    setBusy(true); setError(null);
    const r = await callApi("POST", "/api/points/tickets", { catalogId: item.id, expectedCost: item.cost, requestId });
    setBusy(false);
    if (r.ok) { onDone(`「${item.name}」と交換しました🎁`); onClose(); } else setError(r.message);
  }
  const enough = balance >= item.cost;
  return (
    <div className="flex flex-col gap-3">
      <ErrorText message={error} />
      <div className="rounded-2xl bg-accent-soft p-4">
        <p className="text-lg font-bold text-primary">{item.name}</p>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm">{item.description}</p>
      </div>
      <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
        <dt>いまのポイント</dt><dd className="text-right">{pt(balance)}</dd>
        <dt>必要なポイント</dt><dd className="text-right font-bold">− {pt(item.cost)}</dd>
        <dt className="border-t border-border pt-1">交換後のポイント</dt><dd className="border-t border-border pt-1 text-right font-bold">{pt(balance - item.cost)}</dd>
      </dl>
      <p className="text-xs text-muted">交換したあとでも、取り消せば（使用前なら）ポイントは全額戻ります。</p>
      {!enough && <p className="rounded-2xl bg-field p-3 text-sm">ポイントが、あと {pt(item.cost - balance)} 足りません。</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>やめる</Button>
        <Button type="button" busy={busy} disabled={!enough} onClick={go}>交換する</Button>
      </div>
    </div>
  );
}

// ---------- ホームに出す、申請・お知らせ ----------
export type Inbox = {
  requests: { id: string; ticketId: string; ticketName: string; description: string; requesterName: string; desiredOn: string; requestedAt: string }[];
  notices: { id: string; kind: "approved" | "proposal_sent"; message: string; ticketId: string | null; createdAt: string }[];
};

export function InboxCards({ inbox, onChanged }: { inbox: Inbox; onChanged: (msg: string) => void }) {
  const [req, setReq] = useState<Inbox["requests"][number] | null>(null);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (inbox.requests.length === 0 && inbox.notices.length === 0) return null;

  async function approve() {
    if (!req || busy) return;
    setBusy(true); setError(null);
    const r = await callApi("POST", `/api/points/requests/${req.id}/approve`, {});
    setBusy(false);
    if (r.ok) { setReq(null); onChanged("承認しました。チケットが使用済みになりました"); } else setError(r.message);
  }
  async function openNotice(n: Inbox["notices"][number]) {
    if (n.kind === "approved" && n.ticketId) {
      const r = await callApi<{ ticket: Ticket }>("GET", `/api/points/tickets/${n.ticketId}`);
      if (r.ok) setTicket(r.data.ticket); else { setError(r.message); return; }
    }
    await callApi("POST", `/api/points/notices/${n.id}/read`, {});
    if (n.kind !== "approved") onChanged("");
  }

  return (
    <Card title="お知らせ">
      <ErrorText message={error} />
      <ul className="flex flex-col gap-2">
        {inbox.requests.map((r) => (
          <li key={r.id}>
            <button type="button" onClick={() => { setError(null); setReq(r); }} className="w-full rounded-2xl border border-accent bg-accent-soft p-3 text-left text-sm font-semibold">
              🎁 {r.requesterName}さんから、「{r.ticketName}」の使用申請が届いています
              <span className="mt-0.5 block text-xs font-normal text-muted">タップして内容を見る・承認する</span>
            </button>
          </li>
        ))}
        {inbox.notices.map((n) => (
          <li key={n.id}>
            <button type="button" onClick={() => void openNotice(n)} className="w-full rounded-2xl border border-border bg-field p-3 text-left text-sm font-semibold">
              {n.kind === "approved" ? "🎉" : "✨"} {n.message}
              <span className="mt-0.5 block text-xs font-normal text-muted">{n.kind === "approved" ? "タップして内容を見る" : "タップして閉じる"}</span>
            </button>
          </li>
        ))}
      </ul>
      <Modal open={req !== null} onClose={() => setReq(null)} title="使用申請">
        {req && (
          <div className="flex flex-col gap-3">
            <ErrorText message={error} />
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
              <dt className="text-muted">申請者</dt><dd className="font-semibold">{req.requesterName}</dd>
              <dt className="text-muted">チケット</dt><dd className="font-semibold">{req.ticketName}</dd>
              <dt className="text-muted">使用希望日</dt><dd className="font-semibold">{mdw(req.desiredOn)}</dd>
              <dt className="text-muted">申請日時</dt><dd>{fmtTime(req.requestedAt)}</dd>
            </dl>
            <p className="whitespace-pre-wrap break-words rounded-2xl bg-accent-soft p-3 text-sm">{req.description}</p>
            <ConfirmButton variant="primary" label="承認する" confirmLabel="承認する" busy={busy}
              message={`${mdw(req.desiredOn)}に「${req.ticketName}」を使うことを承認します。承認すると、チケットは使用済みになります。`} onConfirm={approve} />
          </div>
        )}
      </Modal>
      <Modal open={ticket !== null} onClose={() => { setTicket(null); onChanged(""); }} title="承認されたチケット">
        {ticket && <TicketDetail ticket={ticket} onChanged={() => undefined} onClose={() => setTicket(null)} />}
      </Modal>
    </Card>
  );
}
