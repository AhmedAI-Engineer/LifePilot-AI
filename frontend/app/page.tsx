"use client";
import Link from "next/link";
import { useState } from "react";
import { AlarmClock, CalendarPlus, ListChecks, Sparkles } from "lucide-react";
import Chat from "@/components/Chat";
import { api, nice, toWall, type Any } from "@/lib/api";
import { Demo, Empty, Load, useApp, useData } from "@/components/ui";

export default function Home() {
  const { me, act, confirm } = useApp();
  const q = useData<Any>("/overview");
  const notes = useData<Any[]>("/notifications").data || [];
  const [conv, setConv] = useState<number | null>(null);
  const [prompt, setPrompt] = useState<{ text: string; n: number }>({ text: "", n: 0 });
  const hour = toWall(new Date(), me.timezone).getHours();
  const run = (text: string) => setPrompt({ text, n: prompt.n + 1 });
  const card = (title: string, href: string, body: React.ReactNode) =>
    <section className="card p-4"><div className="mb-3 flex justify-between"><h2 className="font-semibold">{title}</h2>{href && <Link className="text-xs text-muted underline" href={href}>Open</Link>}</div>{body}</section>;

  return <div className="rise space-y-5">
    <header><p className="text-sm text-muted">{nice(new Date().toISOString(), me.timezone, { weekday: "long", month: "long", day: "numeric" })}</p>
      <h1 className="font-display text-4xl md:text-5xl">{hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"}, {me.name.split(" ")[0]}.</h1></header>
    <Load q={q}>{(o) => <>
      <section className="card p-5">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-accent"><Sparkles size={15} /> Daily briefing</h2>
        <p className="font-display text-2xl leading-snug">{o.briefing}</p>
        <Ribbon events={o.events} zone={me.timezone} />
      </section>
      <div className="grid grid-cols-3 gap-3">
        {[["Open tasks", o.open], ["Done today", o.done_today], ["Overdue", o.overdue]].map(([l, v]) =>
          <div key={l} className="card p-4"><p className="font-display text-4xl">{v}</p><p className="text-xs text-muted">{l}</p></div>)}
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.4fr_1fr]">
        <section className="card min-w-0 self-start p-4">
          <div className="mb-3 flex flex-wrap gap-2">
            <button className="btn" onClick={() => run("Organize my day")}><Sparkles size={14} /> Organize my day</button>
            <button className="btn" onClick={() => run("Find free time today")}><CalendarPlus size={14} /> Free time</button>
            <button className="btn" onClick={() => run("Follow up on unfinished tasks")}><ListChecks size={14} /> Follow up</button>
            <Link className="btn" href="/tasks?new=1"><AlarmClock size={14} /> New task</Link>
          </div>
          <Chat key={prompt.n} compact conversationId={conv} onConversation={setConv} initial={prompt.text} />
          <div className="mt-3 flex flex-wrap gap-2">{o.suggestions.map((s: string) => <button key={s} className="rounded-full border border-line px-3 py-1 text-xs text-muted hover:text-fg" onClick={() => run(s)}>{s}</button>)}</div>
        </section>
        <div className="min-w-0 space-y-5">
          {card("Today", "/calendar", o.events.length ? <ul className="space-y-2">{o.events.map((e: Any) =>
            <li key={e.id + e.start} className="flex gap-3 text-sm"><span className="w-16 shrink-0 text-muted">{nice(e.start, me.timezone, { hour: "numeric", minute: "2-digit" })}</span><span>{e.title} <Demo on={e.demo} />{e.conflict && <span className="text-warn"> · conflict</span>}</span></li>)}</ul>
            : <Empty>Nothing scheduled today.</Empty>)}
          {card("Reminders", "", o.reminders.length ? <ul className="space-y-2">{o.reminders.map((r: Any) =>
            <li key={r.id} className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label={`Done: ${r.title}`} onChange={() => act(() => api(`/reminders/${r.id}`, "PUT", { title: r.title, due: r.due, done: true }), "Reminder completed")} />
              <span className="flex-1">{r.title} <Demo on={r.demo} /></span><span className="text-xs text-muted">{nice(r.due, me.timezone)}</span>
              <button className="text-xs text-bad" onClick={async () => (await confirm(`Delete “${r.title}”?`)) && act(() => api(`/reminders/${r.id}`, "DELETE"), "Deleted")}>Delete</button></li>)}</ul>
            : <Empty>No reminders. Ask LifePilot to set one.</Empty>)}
          {card("Pending tasks", "/tasks", o.tasks.length ? <ul className="space-y-2">{o.tasks.map((t: Any) =>
            <li key={t.id} className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label={`Complete ${t.title}`} onChange={() => {
              const { id, created_at, completed_at, demo, ...body } = t; act(() => api(`/tasks/${id}`, "PUT", { ...body, status: "done" }), "Task completed"); }} />
              <span className="flex-1">{t.title} <Demo on={t.demo} /></span><span className="text-xs text-muted">{t.priority}</span></li>)}</ul>
            : <Empty>All clear.</Empty>)}
          {card("Notifications", "", notes.length ? <ul className="space-y-1 text-sm">{notes.slice(0, 3).map((n) => <li key={n.id}>{n.title}<span className="block text-xs text-muted">{n.body}</span></li>)}</ul> : <Empty>Nothing needs your attention.</Empty>)}
        </div>
      </div>
      <p className="text-center text-xs text-muted">Exploring? <button className="underline" onClick={() => act(() => api("/demo", "POST"), "Demo data loaded")}>Load labelled demo data</button> or <button className="underline" onClick={() => act(() => api("/demo", "DELETE"), "Demo data removed")}>remove it</button>.</p>
    </>}</Load>
  </div>;
}

/** The day at a glance: 6 AM to midnight with a live "now" marker. */
function Ribbon({ events, zone }: { events: Any[]; zone: string }) {
  const pos = (d: string | Date) => { const w = toWall(d, zone); return Math.min(100, Math.max(0, ((w.getHours() + w.getMinutes() / 60 - 6) / 18) * 100)); };
  return <div className="mt-4" aria-hidden>
    <div className="relative h-7 overflow-hidden rounded-lg bg-raised">
      {events.map((e) => <div key={e.id + e.start} title={e.title} className={`absolute inset-y-1 rounded ${e.conflict ? "bg-warn" : "bg-cool"} opacity-80`} style={{ left: pos(e.start) + "%", width: Math.max(1, pos(e.end) - pos(e.start)) + "%" }} />)}
      <div className="absolute inset-y-0 w-0.5 bg-accent" style={{ left: pos(new Date()) + "%" }} />
    </div>
    <div className="mt-1 flex justify-between text-[10px] text-muted">{["6 AM", "9", "12", "3 PM", "6", "9", "12"].map((t, i) => <span key={i}>{t}</span>)}</div>
  </div>;
}
