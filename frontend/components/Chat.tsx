"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Mic, Paperclip, Send, Square, X } from "lucide-react";
import { api, errorText, fromInput, listen, nice, speak, toInput, type Any } from "@/lib/api";
import { Field, Modal, useApp } from "./ui";

const isTime = (k: string) => ["due", "start", "when", "date"].includes(k);

function ActionCard({ a, reply, onChange }: { a: Any; reply: string; onChange: () => void }) {
  const { me, act } = useApp();
  const [edit, setEdit] = useState<Any | null>(null), [busy, setBusy] = useState(false);
  const decide = async (decision: string, args?: Any) => {
    setBusy(true);
    const ok = await act(async () => { await api(`/actions/${a.id}`, "POST", { decision, args }); onChange(); });
    setBusy(false); return ok;
  };
  const show = (k: string, v: any) => isTime(k) && v ? nice(v, me.timezone) : typeof v === "object" ? JSON.stringify(v) : String(v);
  const color = a.status === "done" ? "text-cool" : a.status === "failed" ? "text-bad" : a.status === "pending" ? "text-warn" : "text-muted";
  return <div className="rounded-xl border border-line bg-raised p-3 text-sm">
    <div className="flex justify-between"><b>{a.label}</b><span className={color}>{a.status === "pending" ? "Needs approval" : a.status}</span></div>
    <dl className="my-2 grid grid-cols-[auto_1fr] gap-x-3 text-xs">{Object.entries(a.args).filter(([, v]) => v != null).map(([k, v]) =>
      <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="break-all">{show(k, v)}</dd></div>)}</dl>
    {a.result && a.status !== "pending" && !reply.includes(a.result) && <p className="whitespace-pre-line text-xs text-muted">{a.result}</p>}
    {a.status === "pending" && <div className="flex flex-wrap gap-2">
      <button className="btn btn-primary" disabled={busy} onClick={() => decide("approve")}>Approve</button>
      <button className="btn" disabled={busy} onClick={() => setEdit({ ...a.args })}>Edit</button>
      <button className="btn btn-danger" disabled={busy} onClick={() => decide("reject")}>Reject</button>
      <button className="btn" disabled={busy} onClick={() => decide("cancel")}>Cancel</button></div>}
    {edit && <Modal title={`Edit: ${a.label}`} onClose={() => setEdit(null)}>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        try {
          const args = Object.fromEntries(Object.entries(edit).map(([k, v]) => [k, typeof a.args[k] === "object" && a.args[k] !== null && typeof v === "string" ? JSON.parse(v) : v]));
          if (await decide("edit", args)) setEdit(null);
        } catch { alert("That field must be valid JSON"); }
      }}>
        {Object.keys(a.args).map((k) => <Field key={k} label={k}>
          {isTime(k) ? <input type="datetime-local" className="input" value={toInput(edit[k], me.timezone)} onChange={(e) => setEdit({ ...edit, [k]: fromInput(e.target.value, me.timezone) })} />
            : typeof a.args[k] === "object" && a.args[k] !== null ? <textarea className="input font-mono text-xs" rows={4} defaultValue={JSON.stringify(a.args[k], null, 1)} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />
            : <input className="input" type={typeof a.args[k] === "number" ? "number" : "text"} value={edit[k] ?? ""} onChange={(e) => setEdit({ ...edit, [k]: typeof a.args[k] === "number" ? Number(e.target.value) : e.target.value })} />}
        </Field>)}
        <button className="btn btn-primary">Save changes</button>
      </form></Modal>}
  </div>;
}

export default function Chat({ conversationId, onConversation, initial, compact, onReply }:
  { conversationId: number | null; onConversation: (id: number) => void; initial?: string; compact?: boolean; onReply?: (q: string, a: string) => void }) {
  const { me, toast, refresh, version } = useApp();
  const [data, setData] = useState<{ messages: Any[]; actions: Any[] }>({ messages: [], actions: [] });
  const [text, setText] = useState(""), [files, setFiles] = useState<Any[]>([]);
  const [live, setLive] = useState<{ q: string; steps: string[]; reply: string } | null>(null);
  const [error, setError] = useState(""), [mic, setMic] = useState<(() => void) | null>(null);
  const end = useRef<HTMLDivElement>(null), sent = useRef(false), busy = useRef(false);

  const load = (id = conversationId) => id ? api(`/conversations/${id}`).then(setData, (e) => setError(e.message)) : Promise.resolve(setData({ messages: [], actions: [] }));
  useEffect(() => { if (!busy.current) load(); }, [conversationId, version]); // eslint-disable-line
  useEffect(() => { if (data.messages.length || live) end.current?.scrollIntoView({ block: "nearest" }); }, [data.messages.length, live?.reply]);
  useEffect(() => { if (initial && !sent.current) { sent.current = true; send(initial); } }, [initial]); // eslint-disable-line

  async function send(q: string) {
    q = q.trim();
    if (!q || busy.current) return;
    busy.current = true; setError(""); setText(""); setLive({ q, steps: [], reply: "" });
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: q, conversation_id: conversationId, attachment_ids: files.map((f) => f.id) }) });
      if (!res.ok) throw new Error(await errorText(res));
      const reader = res.body!.getReader(), dec = new TextDecoder();
      let buf = "", reply = "", cid = conversationId, done = false;
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buf += dec.decode(chunk.value, { stream: true });
        const lines = buf.split("\n"); buf = lines.pop()!;
        for (const line of lines.filter(Boolean)) {
          const ev = JSON.parse(line);
          if (ev.type === "step") setLive((l) => l && { ...l, steps: [...l.steps, ev.label] });
          if (ev.type === "token") { reply += ev.text; setLive((l) => l && { ...l, reply }); }
          if (ev.type === "error") throw new Error(ev.text);
          if (ev.type === "done") { cid = ev.conversation_id; done = true; }
        }
      }
      if (!done) throw new Error("Connection dropped. Check the conversation history before retrying.");
      setFiles([]); await load(cid); onConversation(cid!); refresh();
      onReply?.(q, reply);
      if (me.speak_replies) speak(reply, me);
    } catch (e: any) { setError(e.message); setText(q); }
    busy.current = false; setLive(null);
  }

  const voice = () => {
    if (mic) return mic();
    const stop = listen(me.language, setText, (err) => { setMic(null); if (err) toast(err, true); });
    if (!stop) toast("This browser does not support voice input. Try Chrome, Edge or Safari.", true);
    else setMic(() => stop);
  };
  const attach = async (f?: File) => {
    if (!f) return;
    const body = new FormData(); body.append("file", f);
    try { const a = await api("/attachments", "POST", body); setFiles((x) => [...x, a].slice(-5)); } catch (e: any) { toast(e.message, true); }
  };

  const bubble = (role: string, content: string, key: any, steps: string[] = [], working = false) =>
    <div key={key} className={`rise flex ${role === "user" ? "justify-end" : ""}`}>
      <div className={role === "user" ? "max-w-[85%] rounded-2xl bg-raised px-4 py-2 text-sm" : "max-w-full space-y-2 text-sm"}>
        {steps.length > 0 && <ul aria-label="Agent activity" className="space-y-0.5 border-l border-line pl-3 text-xs text-muted">
          {steps.map((s, i) => <li key={i} className="flex items-center gap-1.5">{working && i === steps.length - 1 ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} className="text-cool" />}{s}</li>)}</ul>}
        <p className="whitespace-pre-line">{content}</p>
      </div></div>;

  return <div className={`flex min-h-0 flex-col gap-3 ${compact ? "" : "h-full"}`}>
    <div className={`space-y-4 overflow-auto ${compact ? "max-h-96" : "flex-1"}`} aria-live="polite">
      {!data.messages.length && !live && <p className="py-4 text-sm text-muted">{me.name.split(" ")[0]}, tell me what needs doing. Try “Remind me tomorrow at 8 AM to plan the week”.</p>}
      {data.messages.map((m) => <div key={m.id} className="space-y-2">{bubble(m.role, m.content, m.id, m.steps)}
        {data.actions.filter((a) => a.message_id === m.id).map((a) => <ActionCard key={a.id} a={a} reply={m.content} onChange={() => load()} />)}</div>)}
      {live && <>{bubble("user", live.q, "q")}{bubble("assistant", live.reply, "a", live.steps.length ? live.steps : ["Sending"], !live.reply)}</>}
      <div ref={end} />
    </div>
    {error && <p role="alert" className="text-sm text-bad">{error}</p>}
    {files.length > 0 && <div className="flex flex-wrap gap-2">{files.map((f) => <button key={f.id} className="btn" onClick={() => setFiles(files.filter((x) => x !== f))} aria-label={`Remove ${f.name}`}>{f.name}<X size={12} /></button>)}</div>}
    <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="flex items-center gap-1.5 rounded-2xl border border-line bg-raised p-1.5 focus-within:border-accent">
      <label className="btn cursor-pointer !border-0" title="Attach a text file"><Paperclip size={16} /><span className="sr-only">Attach file</span>
        <input type="file" className="sr-only" accept=".txt,.md,.csv,.json,.ics,.log" onChange={(e) => { attach(e.target.files?.[0]); e.target.value = ""; }} /></label>
      <input data-ask className="min-w-0 flex-1 bg-transparent px-1 text-sm outline-none" placeholder={mic ? "Listening…" : "Ask LifePilot"} aria-label="Ask LifePilot" maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" className={`btn !border-0 ${mic ? "text-bad" : ""}`} onClick={voice} aria-label={mic ? "Stop listening" : "Voice input"} aria-pressed={!!mic}>{mic ? <Square size={16} /> : <Mic size={16} />}</button>
      <button className="btn btn-primary" disabled={!text.trim() || !!live} aria-label="Send"><Send size={16} /></button>
    </form>
  </div>;
}
