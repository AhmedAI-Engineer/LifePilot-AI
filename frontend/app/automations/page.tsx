"use client";
import { useState } from "react";
import { ArrowDown, ArrowUp, Pause, Play, Plus, Sparkles, Trash2 } from "lucide-react";
import { api, nice, type Any } from "@/lib/api";
import { Empty, Field, Load, Modal, Page, Select, useApp, useData } from "@/components/ui";

const COND: [string, string][] = [["open_tasks_over", "Open tasks are more than"], ["no_events_today", "No events today"], ["weekdays_only", "It is a weekday"]];
const ACT: [string, string][] = [["notify", "Send me a notification"], ["create_task", "Create a task"], ["create_reminder", "Remind me in 1 hour"], ["briefing", "Send daily briefing"]];
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const summary = (t: Any) => t.type === "manual" ? "Manual run only" : `${t.every === "weekly" ? DAYS[t.weekday ?? 0] + "s" : t.every} ${t.every === "hourly" ? `at minute ${t.time.slice(3)}` : "at " + t.time}`;
const body = ({ name, trigger, conditions, actions, enabled }: Any) => ({ name, trigger, conditions, actions, enabled });

export default function Automations() {
  const { me, act, confirm, toast } = useApp();
  const q = useData<Any[]>("/automations"), runs = useData<Any[]>("/runs");
  const [text, setText] = useState(""), [edit, setEdit] = useState<Any | null>(null), [busy, setBusy] = useState(false);
  const draft = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { setEdit(await api("/automations/draft", "POST", { text })); } catch (err: any) { toast(err.message, true); }
    setBusy(false);
  };
  const setList = (key: string, i: number, patch: Any | null, swap?: number) => {
    const list = [...edit![key]];
    if (swap !== undefined) [list[i], list[swap]] = [list[swap], list[i]];
    else if (patch) list[i] = { ...list[i], ...patch };
    else list.splice(i, 1);
    setEdit({ ...edit, [key]: list });
  };
  const node = (kind: string, children: React.ReactNode, key?: any) => <div key={key}>
    <div className="rounded-xl border border-line bg-raised p-3"><p className="mb-2 text-xs font-semibold text-accent">{kind}</p>{children}</div>
    <div className="mx-auto h-3 w-px bg-line" /></div>;

  return <Page title="Automations" sub="Describe a routine, check the workflow, switch it on." actions={<button className="btn" onClick={() => setEdit({ name: "", trigger: { type: "schedule", every: "daily", time: "08:00" }, conditions: [], actions: [{ type: "notify", text: "" }], enabled: true })}><Plus size={15} /> Build manually</button>}>
    <form onSubmit={draft} className="card flex flex-col gap-2 p-3 sm:flex-row">
      <input className="input" required maxLength={200} aria-label="Describe an automation" placeholder="Every weekday at 8 AM send me my daily briefing" value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn btn-primary shrink-0" disabled={busy}><Sparkles size={15} /> {busy ? "Drafting…" : "Draft workflow"}</button>
    </form>
    <Load q={q}>{(list) => list.length ? <div className="grid gap-3 md:grid-cols-2">{list.map((a) => <article key={a.id} className="card space-y-2 p-4">
      <div className="flex justify-between gap-2"><h2 className="font-medium">{a.name}</h2><span className={`text-xs ${a.enabled ? "text-cool" : "text-muted"}`}>{a.enabled ? "Active" : "Paused"}</span></div>
      <p className="text-xs text-muted">{summary(a.trigger)} → {a.actions.map((x: Any) => ACT.find((y) => y[0] === x.type)?.[1]).join(", ")}{a.next_run && ` · next ${nice(a.next_run, me.timezone)}`}</p>
      <div className="flex flex-wrap gap-2">
        <button className="btn" onClick={() => act(() => api(`/automations/${a.id}/run`, "POST"), "Run finished. See history.")}><Play size={13} /> Run now</button>
        <button className="btn" onClick={() => act(() => api(`/automations/${a.id}`, "PUT", { ...body(a), enabled: !a.enabled }), a.enabled ? "Paused" : "Resumed")}>{a.enabled ? <><Pause size={13} /> Pause</> : "Resume"}</button>
        <button className="btn" onClick={() => setEdit(a)}>Edit</button>
        <button className="btn btn-danger" onClick={async () => (await confirm(`Delete “${a.name}” and its history?`)) && act(() => api(`/automations/${a.id}`, "DELETE"), "Deleted")}><Trash2 size={13} /> Delete</button>
      </div></article>)}</div> : <Empty>No automations yet. Describe one above.</Empty>}</Load>
    <section className="card p-4"><h2 className="mb-2 font-semibold">Execution history</h2>
      <Load q={runs}>{(r) => r.length ? <ul className="space-y-1 text-sm">{r.map((x) => <li key={x.id}><details><summary className="cursor-pointer">
        <span className={x.status === "success" ? "text-cool" : x.status === "failed" ? "text-bad" : "text-warn"}>{x.status}</span> · {q.data?.find((a) => a.id === x.automation_id)?.name} · {nice(x.created_at, me.timezone)}</summary>
        <ol className="ml-5 list-decimal text-xs text-muted">{x.log.map((l: string, i: number) => <li key={i}>{l}</li>)}</ol></details></li>)}</ul> : <Empty>No runs yet.</Empty>}</Load></section>

    {edit && <Modal title="Workflow builder" onClose={() => setEdit(null)}>
      <form className="space-y-2" onSubmit={async (e) => { e.preventDefault();
        if (await act(() => api(edit.id ? `/automations/${edit.id}` : "/automations", edit.id ? "PUT" : "POST", body(edit)), "Automation saved")) { setEdit(null); setText(""); } }}>
        <Field label="Name"><input className="input" required maxLength={200} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
        {node("WHEN", <div className="grid grid-cols-2 gap-2">
          <Select label="Trigger" value={edit.trigger.type === "manual" ? "manual" : edit.trigger.every} options={["hourly", "daily", "weekdays", "weekly", "manual"]}
            onChange={(v) => setEdit({ ...edit, trigger: v === "manual" ? { type: "manual", time: edit.trigger.time } : { type: "schedule", every: v, time: edit.trigger.time, weekday: edit.trigger.weekday ?? 0 } })} />
          <input type="time" required className="input" aria-label="Time" value={edit.trigger.time} onChange={(e) => setEdit({ ...edit, trigger: { ...edit.trigger, time: e.target.value } })} />
          {edit.trigger.every === "weekly" && <Select label="Weekday" value={String(edit.trigger.weekday ?? 0)} onChange={(v) => setEdit({ ...edit, trigger: { ...edit.trigger, weekday: Number(v) } })} options={DAYS.map((d, i) => [String(i), d])} />}
        </div>)}
        {edit.conditions.map((c: Any, i: number) => node("ONLY IF", <div className="flex gap-2">
          <Select label="Condition" value={c.type} options={COND} onChange={(v) => setList("conditions", i, { type: v })} />
          {c.type === "open_tasks_over" && <input type="number" min={0} max={1000} className="input !w-20" aria-label="Threshold" value={c.value} onChange={(e) => setList("conditions", i, { value: Number(e.target.value) })} />}
          <button type="button" className="btn" aria-label="Remove condition" onClick={() => setList("conditions", i, null)}><Trash2 size={13} /></button></div>, "c" + i))}
        {edit.actions.map((a: Any, i: number) => node(`THEN · step ${i + 1}`, <div className="space-y-2">
          <Select label="Action" value={a.type} options={ACT} onChange={(v) => setList("actions", i, { type: v })} />
          {a.type !== "briefing" && <input className="input" maxLength={200} aria-label="Text" placeholder="Text (defaults to the name)" value={a.text} onChange={(e) => setList("actions", i, { text: e.target.value })} />}
          <div className="flex gap-2">
            <button type="button" className="btn" disabled={i === 0} aria-label="Move step up" onClick={() => setList("actions", i, null, i - 1)}><ArrowUp size={13} /></button>
            <button type="button" className="btn" disabled={i === edit.actions.length - 1} aria-label="Move step down" onClick={() => setList("actions", i, null, i + 1)}><ArrowDown size={13} /></button>
            <button type="button" className="btn" disabled={edit.actions.length === 1} aria-label="Remove step" onClick={() => setList("actions", i, null)}><Trash2 size={13} /></button></div></div>, "a" + i))}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" disabled={edit.conditions.length >= 5} onClick={() => setEdit({ ...edit, conditions: [...edit.conditions, { type: "weekdays_only", value: 0 }] })}>+ Condition</button>
          <button type="button" className="btn" disabled={edit.actions.length >= 10} onClick={() => setEdit({ ...edit, actions: [...edit.actions, { type: "notify", text: "" }] })}>+ Step</button>
          <button className="btn btn-primary ml-auto">Save and activate</button></div>
      </form></Modal>}
  </Page>;
}
