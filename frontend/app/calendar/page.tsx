"use client";
import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Repeat, TriangleAlert } from "lucide-react";
import { api, fromWall, toInput, fromInput, toWall, type Any } from "@/lib/api";
import { Demo, Field, Load, Modal, Page, Select, Tabs, useApp, useData } from "@/components/ui";

const DAY = 86400000, HOUR = 48;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const monday = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));
const hm = (d: Date) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export default function Calendar() {
  const { me, act, confirm } = useApp();
  const [zone, setZone] = useState<string>(me.timezone);
  const [view, setView] = useState<"day" | "week" | "month">("week");
  const [anchor, setAnchor] = useState(() => toWall(new Date(), me.timezone));
  const [edit, setEdit] = useState<Any | null>(null);
  const grab = useRef(0);

  const first = view === "day" ? addDays(anchor, 0) : view === "week" ? monday(anchor) : monday(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
  const days = Array.from({ length: view === "day" ? 1 : view === "week" ? 7 : 42 }, (_, i) => addDays(first, i));
  const q = useData<Any[]>(`/agenda?start=${fromWall(first, zone).toISOString()}&end=${fromWall(addDays(days.at(-1)!, 1), zone).toISOString()}`);
  const events: Any[] = (q.data || []).map((e: Any) => ({ ...e, a: toWall(e.start, zone), b: toWall(e.end, zone) }));
  const shift = (n: number) => setAnchor(view === "month" ? new Date(anchor.getFullYear(), anchor.getMonth() + n, 1) : addDays(anchor, n * (view === "week" ? 7 : 1)));

  const open = (e?: Any, at?: Date) => setEdit(e
    ? { id: e.id, title: e.title, description: e.description, repeat: e.repeat, start: toInput(e.series_start, zone), end: toInput(e.series_end, zone), conflict: e.conflict }
    : { title: "", description: "", repeat: "none", start: toInput(fromWall(at || new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 9), zone).toISOString(), zone), end: toInput(fromWall(new Date((at || new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 9)).getTime() + 3600000), zone).toISOString(), zone) });

  const move = (ev: React.DragEvent, day: Date, minutes: number | null) => {
    ev.preventDefault();
    const e = events.find((x) => x.id + x.start === ev.dataTransfer.getData("text"));
    if (!e) return;
    const start = new Date(day); start.setHours(0, minutes ?? e.a.getHours() * 60 + e.a.getMinutes(), 0, 0);
    // a recurring series shifts as a whole by the same amount
    const delta = start.getTime() - e.a.getTime();
    const s = toWall(e.series_start, zone), f = toWall(e.series_end, zone);
    act(() => api(`/events/${e.id}`, "PUT", { title: e.title, description: e.description, repeat: e.repeat,
      start: fromWall(new Date(s.getTime() + delta), zone).toISOString(), end: fromWall(new Date(f.getTime() + delta), zone).toISOString() }),
      e.repeat === "none" ? "Event moved" : "Whole series moved");
  };

  const chip = (e: Any, style?: React.CSSProperties) => <button key={e.id + e.start} draggable title={`${e.title}, ${hm(e.a)} to ${hm(e.b)}`}
    onDragStart={(ev) => { ev.dataTransfer.setData("text", e.id + e.start); grab.current = ev.clientY - ev.currentTarget.getBoundingClientRect().top; }}
    onClick={(ev) => { ev.stopPropagation(); open(e); }} style={style}
    className={`overflow-hidden rounded-md border-l-2 px-1.5 text-left text-xs ${e.conflict ? "border-warn bg-warn/20" : "border-cool bg-cool/20"} ${style ? "absolute" : "block w-full truncate"} ${style && Number(style.height) < 36 ? "truncate whitespace-nowrap" : ""}`}>
    {e.conflict && <TriangleAlert size={10} className="mr-1 inline text-warn" aria-label="Conflict" />}{e.repeat !== "none" && <Repeat size={10} className="mr-1 inline" aria-label="Recurring" />}{e.title} <Demo on={e.demo} />
    {style && Number(style.height) >= 36 && <span className="block text-[10px] text-muted">{hm(e.a)}</span>}</button>;

  /** side-by-side columns for overlapping events */
  const layout = (day: Date) => {
    const lo = day.getTime(), hi = lo + DAY;
    const list = events.filter((e) => e.a.getTime() < hi && e.b.getTime() > lo);
    // group events that overlap, so only those share the width
    const groups: { end: number; cols: number[]; items: { e: Any; c: number }[] }[] = [];
    for (const e of list) {
      let g = groups.at(-1);
      if (!g || e.a.getTime() >= g.end) groups.push((g = { end: 0, cols: [], items: [] }));
      let c = g.cols.findIndex((end) => end <= e.a.getTime());
      if (c < 0) c = g.cols.length;
      g.cols[c] = e.b.getTime(); g.end = Math.max(g.end, e.b.getTime()); g.items.push({ e, c });
    }
    return groups.flatMap((g) => g.items.map(({ e, c }) => {
      const top = Math.max(0, (e.a.getTime() - lo) / 3600000) * HOUR, bottom = Math.min(24, (e.b.getTime() - lo) / 3600000) * HOUR;
      return chip(e, { top, height: Math.max(20, bottom - top - 2), left: `${(c / g.cols.length) * 100}%`, width: `${100 / g.cols.length - 1}%` });
    }));
  };

  const zones = Array.from(new Set([me.timezone, "UTC", ...((Intl as any).supportedValuesOf?.("timeZone") || [])])) as string[];
  const label = view === "month" ? anchor.toLocaleDateString(undefined, { month: "long", year: "numeric" })
    : view === "day" ? anchor.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })
    : `${first.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${days[6].toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;

  return <Page title="Life Calendar" sub="Drag to reschedule, or open an event to edit it." actions={<button className="btn btn-primary" onClick={() => open()}><Plus size={15} /> New event</button>}>
    <div className="flex flex-wrap items-center gap-2">
      <Tabs value={view} set={setView} items={["day", "week", "month"]} />
      <button className="btn" aria-label="Previous" onClick={() => shift(-1)}><ChevronLeft size={15} /></button>
      <button className="btn" onClick={() => setAnchor(toWall(new Date(), zone))}>Today</button>
      <button className="btn" aria-label="Next" onClick={() => shift(1)}><ChevronRight size={15} /></button>
      <b className="font-medium">{label}</b>
      <div className="ml-auto w-56"><Select label="Viewing time zone" value={zone} onChange={setZone} options={zones.map((z) => [z, z])} /></div>
    </div>
    <Load q={q}>{() => view === "month" ?
      <div className="card grid grid-cols-7 overflow-hidden">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="border-b border-line p-2 text-xs text-muted">{d}</div>)}
        {days.map((d) => <div key={+d} onDragOver={(e) => e.preventDefault()} onDrop={(e) => move(e, d, null)} className={`min-h-24 min-w-0 space-y-1 border-b border-r border-line p-1 ${d.getMonth() !== anchor.getMonth() ? "opacity-40" : ""}`}>
          <button className={`rounded-full px-1.5 text-xs ${same(d, toWall(new Date(), zone)) ? "bg-accent text-on-accent" : ""}`} aria-label={`Open ${d.toDateString()}`} onClick={() => { setAnchor(d); setView("day"); }}>{d.getDate()}</button>
          {events.filter((e) => e.a.getTime() < +addDays(d, 1) && e.b.getTime() > +d).map((e) => chip(e))}
        </div>)}
      </div>
      : <div className="card max-h-[65dvh] overflow-auto" ref={(el) => { if (el && !el.dataset.at) { el.dataset.at = "1"; el.scrollTop = 7 * HOUR; } }}>
        <div className={view === "week" ? "min-w-[46rem]" : ""}>
          <div className="sticky top-0 z-10 flex border-b border-line bg-panel pl-12">{days.map((d) => <div key={+d} className={`flex-1 p-2 text-center text-xs ${same(d, toWall(new Date(), zone)) ? "font-bold text-accent" : "text-muted"}`}>{d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" })}</div>)}</div>
          <div className="flex" style={{ height: 24 * HOUR }}>
            <div className="w-12 shrink-0">{Array.from({ length: 24 }, (_, h) => <div key={h} style={{ height: HOUR }} className="pr-1 text-right text-[10px] text-muted">{h % 12 || 12} {h < 12 ? "am" : "pm"}</div>)}</div>
            {days.map((d) => <div key={+d} className="relative flex-1 border-l border-line" style={{ backgroundImage: `repeating-linear-gradient(var(--line) 0 1px, transparent 1px ${HOUR}px)` }}
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => move(e, d, Math.max(0, Math.round((e.clientY - e.currentTarget.getBoundingClientRect().top - grab.current) / HOUR * 4) * 15))}
              onClick={(e) => { const h = Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / HOUR); open(undefined, new Date(d.getFullYear(), d.getMonth(), d.getDate(), h)); }}>
              {layout(d)}</div>)}
          </div>
        </div>
      </div>}</Load>
    {edit && <Modal title={edit.id ? "Edit event" : "New event"} onClose={() => setEdit(null)}>
      <form className="space-y-3" onSubmit={async (ev) => {
        ev.preventDefault();
        const body = { title: edit.title, description: edit.description, repeat: edit.repeat, start: fromInput(edit.start, zone), end: fromInput(edit.end, zone) };
        if (await act(() => api(edit.id ? `/events/${edit.id}` : "/events", edit.id ? "PUT" : "POST", body), "Event saved")) setEdit(null);
      }}>
        {edit.id && edit.repeat !== "none" && <p className="text-xs text-warn">Changes apply to the whole recurring series.</p>}
        <Field label="Title"><input className="input" required maxLength={200} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">{["start", "end"].map((k) => <Field key={k} label={k === "start" ? `Starts (${zone})` : "Ends"}><input type="datetime-local" required className="input" value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /></Field>)}</div>
        <Field label="Repeats"><Select label="Repeats" value={edit.repeat} onChange={(v) => setEdit({ ...edit, repeat: v })} options={["none", "daily", "weekdays", "weekly", "monthly"]} /></Field>
        <Field label="Notes"><textarea className="input" maxLength={2000} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
        <div className="flex flex-wrap justify-between gap-2">
          <button className="btn btn-primary">Save</button>
          {edit.id && edit.repeat === "none" && <button type="button" className="btn" onClick={async () => { if (await act(() => api(`/events/${edit.id}/reschedule`, "POST"), "Moved to the next free slot")) setEdit(null); }}>{edit.conflict ? "Resolve conflict" : "Smart reschedule"}</button>}
          {edit.id && <button type="button" className="btn btn-danger" onClick={async () => { const id = edit.id, what = edit.repeat === "none" ? "this event" : "the whole series"; setEdit(null); if (await confirm(`Delete ${what}?`)) act(() => api(`/events/${id}`, "DELETE"), "Deleted"); }}>Delete</button>}
        </div>
      </form></Modal>}
  </Page>;
}
