"use client";
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { api, type Any } from "@/lib/api";
import { Demo, Empty, Field, Load, Modal, Page, Select, useApp, useData } from "@/components/ui";

const CATS: [string, string][] = [["preference", "Preferences"], ["person", "Important people"], ["routine", "Routines"], ["commitment", "Commitments"], ["goal", "Goals"], ["work", "Work context"]];

export default function Memory() {
  const { act, confirm } = useApp();
  const [text, setText] = useState(""), [query, setQuery] = useState(""), [cat, setCat] = useState("all"), [edit, setEdit] = useState<Any | null>(null);
  useEffect(() => { const t = setTimeout(() => setQuery(text.trim()), 250); return () => clearTimeout(t); }, [text]);
  const q = useData<Any[]>(query ? "/memory-search?q=" + encodeURIComponent(query) : "/memories");
  return <Page title="Life Memory" sub="What LifePilot knows about you. You can change or erase any of it." actions={<button className="btn btn-primary" onClick={() => setEdit({ category: "preference", content: "" })}><Plus size={15} /> Add memory</button>}>
    <div className="flex flex-wrap gap-2"><input className="input !w-72" placeholder="Search memory" aria-label="Search memory" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="w-48"><Select label="Category" value={cat} onChange={setCat} options={[["all", "All categories"], ...CATS]} /></div></div>
    <Load q={q}>{(all) => { const list = all.filter((m) => cat === "all" || m.category === cat); return list.length ? <div className="grid gap-3 md:grid-cols-2">{list.map((m) =>
      <article key={m.id} className="card space-y-2 p-4"><p className="text-xs text-accent">{CATS.find((c) => c[0] === m.category)?.[1]} <Demo on={m.demo} /></p><p className="text-sm">{m.content}</p>
        <div className="flex gap-2"><button className="btn" onClick={() => setEdit(m)}>Edit</button>
          <button className="btn btn-danger" onClick={async () => (await confirm("Erase this memory permanently?")) && act(() => api(`/memories/${m.id}`, "DELETE"), "Erased")}>Delete</button></div></article>)}</div>
      : <Empty>{query ? "No memory matches. Search matches words, not meaning." : "Nothing remembered yet."}</Empty>; }}</Load>
    {edit && <Modal title={edit.id ? "Edit memory" : "New memory"} onClose={() => setEdit(null)}>
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault();
        if (await act(() => api(edit.id ? `/memories/${edit.id}` : "/memories", edit.id ? "PUT" : "POST", { category: edit.category, content: edit.content }), "Saved")) setEdit(null); }}>
        <Field label="Category"><Select label="Category" value={edit.category} onChange={(v) => setEdit({ ...edit, category: v })} options={CATS} /></Field>
        <Field label="What should I remember?"><textarea className="input" rows={4} required maxLength={2000} value={edit.content} onChange={(e) => setEdit({ ...edit, content: e.target.value })} /></Field>
        <button className="btn btn-primary">Save</button></form></Modal>}
  </Page>;
}
