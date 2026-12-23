"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Sparkles } from "lucide-react";
import { api, fromInput, nice, toInput, toWall, type Any } from "@/lib/api";
import { Demo, Empty, Field, Load, Modal, Page, Select, Tabs, useApp, useData } from "@/components/ui";

const COLS: [string, string][] = [["todo", "To do"], ["doing", "In progress"], ["done", "Done"]];
const PRIORITIES = ["low", "medium", "high", "urgent"];
const body = ({ id, created_at, completed_at, demo, ...t }: Any) => t;

export default function Tasks() {
  const { me, act, confirm } = useApp();
  const q = useData<Any[]>("/tasks"), goals = useData<Any[]>("/goals");
  const [view, setView] = useState("board"), [text, setText] = useState(""), [priority, setPriority] = useState("all");
  const [edit, setEdit] = useState<Any | null>(null), [goal, setGoal] = useState<Any | null>(null), [sub, setSub] = useState("");
  const [month, setMonth] = useState(() => toWall(new Date(), me.timezone));
  const blank = { title: "", notes: "", status: "todo", priority: "medium", due: null, subtasks: [], goal_id: null };
  useEffect(() => { if (location.search.includes("new=1")) { setEdit(blank); history.replaceState(null, "", "/tasks"); } }, []); // eslint-disable-line
  const save = (t: Any, msg = "Task saved") => act(() => api(t.id ? `/tasks/${t.id}` : "/tasks", t.id ? "PUT" : "POST", body(t)), msg);

  const card = (t: Any) => {
    const done = t.subtasks.filter((s: Any) => s.done).length, late = t.due && t.status !== "done" && new Date(t.due) < new Date();
    return <article key={t.id} draggable onDragStart={(e) => e.dataTransfer.setData("text", String(t.id))} className="rise rounded-xl border border-line bg-raised p-3">
      <button className="w-full text-left text-sm font-medium" onClick={() => setEdit(t)}>{t.title} <Demo on={t.demo} /></button>
      <p className="mt-1 flex flex-wrap gap-2 text-xs text-muted"><span className={t.priority === "urgent" ? "text-bad" : t.priority === "high" ? "text-warn" : ""}>{t.priority}</span>
        {t.due && <span className={late ? "text-bad" : ""}>{late ? "Overdue · " : ""}{nice(t.due, me.timezone)}</span>}{t.subtasks.length > 0 && <span>{done}/{t.subtasks.length} subtasks</span>}</p>
      <select aria-label={`Status of ${t.title}`} className="mt-2 rounded border border-line bg-panel text-xs" value={t.status} onChange={(e) => save({ ...t, status: e.target.value }, "Status updated")}>{COLS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
    </article>;
  };

  return <Page title="Tasks & Goals" actions={<>
    <Link className="btn" href="/assistant?q=Organize%20my%20day"><Sparkles size={15} /> Plan my day</Link>
    <button className="btn" onClick={() => setGoal({ title: "", target_date: null, progress: 0 })}><Plus size={15} /> Goal</button>
    <button className="btn btn-primary" onClick={() => setEdit(blank)}><Plus size={15} /> Task</button></>}>
    <div className="flex flex-wrap gap-2"><Tabs value={view} set={setView} items={["board", "list", "calendar", "goals"]} />
      <input className="input !w-48" placeholder="Search tasks" aria-label="Search tasks" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="w-36"><Select label="Priority filter" value={priority} onChange={setPriority} options={["all", ...PRIORITIES]} /></div></div>
    <Load q={q}>{(all) => {
      const tasks = all.filter((t) => t.title.toLowerCase().includes(text.toLowerCase()) && (priority === "all" || t.priority === priority))
        .sort((a, b) => PRIORITIES.indexOf(b.priority) - PRIORITIES.indexOf(a.priority));
      if (view === "board") return <div className="grid gap-4 md:grid-cols-3">{COLS.map(([s, l]) => <section key={s} className="card min-h-40 space-y-2 p-3" aria-label={l}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { const t = all.find((x) => String(x.id) === e.dataTransfer.getData("text")); if (t && t.status !== s) save({ ...t, status: s }, `Moved to ${l}`); }}>
        <h2 className="text-sm font-semibold">{l} <span className="text-muted">{tasks.filter((t) => t.status === s).length}</span></h2>
        {tasks.filter((t) => t.status === s).map(card)}{!tasks.some((t) => t.status === s) && <Empty>Drop tasks here</Empty>}</section>)}</div>;
      if (view === "list") return tasks.length ? <div className="grid gap-2">{tasks.map(card)}</div> : <Empty>No tasks match.</Empty>;
      if (view === "calendar") {
        const y = month.getFullYear(), m = month.getMonth(), offset = (new Date(y, m, 1).getDay() + 6) % 7;
        return <div className="space-y-2"><div className="flex items-center gap-2">
          <button className="btn" aria-label="Previous month" onClick={() => setMonth(new Date(y, m - 1, 1))}><ChevronLeft size={14} /></button>
          <b>{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</b>
          <button className="btn" aria-label="Next month" onClick={() => setMonth(new Date(y, m + 1, 1))}><ChevronRight size={14} /></button></div>
          <div className="card grid grid-cols-7">{Array.from({ length: 42 }, (_, i) => { const d = new Date(y, m, i - offset + 1);
            return <div key={i} className={`min-h-20 min-w-0 border-b border-r border-line p-1 text-xs ${d.getMonth() !== m ? "opacity-40" : ""}`}>{d.getDate()}
              {tasks.filter((t) => t.due && toWall(t.due, me.timezone).toDateString() === d.toDateString()).map((t) => <button key={t.id} className="block w-full truncate rounded bg-cool/20 px-1 text-left" onClick={() => setEdit(t)}>{t.title}</button>)}</div>; })}</div></div>;
      }
      return <Load q={goals}>{(list) => list.length ? <div className="grid gap-4 md:grid-cols-2">{list.map((g) => {
        const linked = all.filter((t) => t.goal_id === g.id);
        const pct = linked.length ? Math.round((linked.filter((t) => t.status === "done").length / linked.length) * 100) : g.progress;
        return <button key={g.id} className="card p-4 text-left" onClick={() => setGoal(g)}><p className="font-medium">{g.title} <Demo on={g.demo} /></p>
          <progress className="mt-2 h-2 w-full accent-[var(--accent)]" max={100} value={pct} aria-label={`${g.title} progress`} />
          <p className="text-xs text-muted">{pct}% · {linked.length ? `${linked.length} linked task(s)` : "manual progress"}{g.target_date && ` · by ${nice(g.target_date, me.timezone, { dateStyle: "medium" })}`}</p></button>; })}</div>
        : <Empty>No goals yet. Add one to track progress.</Empty>}</Load>;
    }}</Load>

    {edit && <Modal title={edit.id ? "Edit task" : "New task"} onClose={() => setEdit(null)}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await save(edit)) setEdit(null); }}>
        <Field label="Title"><input className="input" required maxLength={200} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Priority"><Select label="Priority" value={edit.priority} onChange={(v) => setEdit({ ...edit, priority: v })} options={PRIORITIES} /></Field>
          <Field label="Status"><Select label="Status" value={edit.status} onChange={(v) => setEdit({ ...edit, status: v })} options={COLS} /></Field>
          <Field label="Deadline"><input type="datetime-local" className="input" value={toInput(edit.due, me.timezone)} onChange={(e) => setEdit({ ...edit, due: fromInput(e.target.value, me.timezone) })} /></Field>
          <Field label="Goal"><Select label="Goal" value={String(edit.goal_id ?? "")} onChange={(v) => setEdit({ ...edit, goal_id: v ? Number(v) : null })} options={[["", "No goal"], ...(goals.data || []).map((g) => [String(g.id), g.title] as [string, string])]} /></Field>
        </div>
        <Field label="Notes"><textarea className="input" maxLength={4000} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
        <fieldset className="space-y-1"><legend className="text-xs text-muted">Subtasks</legend>
          {edit.subtasks.map((s: Any, i: number) => <div key={i} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={s.done} aria-label={s.title} onChange={() => setEdit({ ...edit, subtasks: edit.subtasks.map((x: Any, j: number) => (j === i ? { ...x, done: !x.done } : x)) })} /><span className="flex-1">{s.title}</span>
            <button type="button" className="text-xs text-bad" onClick={() => setEdit({ ...edit, subtasks: edit.subtasks.filter((_: Any, j: number) => j !== i) })}>Remove</button></div>)}
          <div className="flex gap-2"><input className="input" placeholder="Add a subtask" aria-label="New subtask" maxLength={200} value={sub} onChange={(e) => setSub(e.target.value)} />
            <button type="button" className="btn" disabled={!sub.trim()} onClick={() => { setEdit({ ...edit, subtasks: [...edit.subtasks, { title: sub.trim(), done: false }] }); setSub(""); }}>Add</button></div></fieldset>
        <div className="flex justify-between"><button className="btn btn-primary">Save</button>
          {edit.id && <button type="button" className="btn btn-danger" onClick={async () => { const id = edit.id; setEdit(null); if (await confirm("Delete this task?")) act(() => api(`/tasks/${id}`, "DELETE"), "Deleted"); }}>Delete</button>}</div>
      </form></Modal>}
    {goal && <Modal title={goal.id ? "Edit goal" : "New goal"} onClose={() => setGoal(null)}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const { title, target_date, progress } = goal;
        if (await act(() => api(goal.id ? `/goals/${goal.id}` : "/goals", goal.id ? "PUT" : "POST", { title, target_date, progress }), "Goal saved")) { setGoal(null); setView("goals"); } }}>
        <Field label="Title"><input className="input" required maxLength={200} value={goal.title} onChange={(e) => setGoal({ ...goal, title: e.target.value })} /></Field>
        <Field label="Target date"><input type="datetime-local" className="input" value={toInput(goal.target_date, me.timezone)} onChange={(e) => setGoal({ ...goal, target_date: fromInput(e.target.value, me.timezone) })} /></Field>
        <Field label={`Manual progress: ${goal.progress}% (used when no tasks are linked)`}><input type="range" className="w-full" value={goal.progress} onChange={(e) => setGoal({ ...goal, progress: Number(e.target.value) })} /></Field>
        <div className="flex justify-between"><button className="btn btn-primary">Save</button>
          {goal.id && <button type="button" className="btn btn-danger" onClick={async () => { const id = goal.id; setGoal(null); if (await confirm("Delete this goal? Its tasks are kept.")) act(() => api(`/goals/${id}`, "DELETE"), "Deleted"); }}>Delete</button>}</div>
      </form></Modal>}
  </Page>;
}
