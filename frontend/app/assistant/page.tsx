"use client";
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Chat from "@/components/Chat";
import { api, type Any } from "@/lib/api";
import { Load, Page, useApp, useData } from "@/components/ui";

export default function Assistant() {
  const { act, confirm } = useApp();
  const q = useData<Any[]>("/conversations");
  const [conv, setConv] = useState<number | null>(null), [fresh, setFresh] = useState(0);
  const [initial, setInitial] = useState<string | undefined>();
  const [filter, setFilter] = useState("");
  useEffect(() => {
    const text = new URLSearchParams(location.search).get("q");
    if (text) { setInitial(text); history.replaceState(null, "", "/assistant"); }
  }, []);
  const start = (id: number | null) => { setConv(id); setInitial(undefined); setFresh((n) => n + 1); };
  return <Page title="Assistant" sub="Every action is shown before or after it runs." actions={<button className="btn btn-primary" onClick={() => start(null)}><Plus size={15} /> New chat</button>}>
    <div className="grid grid-cols-1 gap-4 md:grid-cols-[15rem_1fr]">
      <aside className="card min-w-0 max-h-44 space-y-1 overflow-auto p-2 md:max-h-[70dvh]" aria-label="Conversation history">
        <input className="input" placeholder="Filter history" aria-label="Filter history" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <Load q={q}>{(list) => <>{!list.length && <p className="p-2 text-xs text-muted">No conversations yet.</p>}
          {list.filter((c) => c.title.toLowerCase().includes(filter.toLowerCase())).map((c) => <div key={c.id} className={`flex items-center rounded-lg ${conv === c.id ? "bg-raised" : ""}`}>
            <button className="min-w-0 flex-1 truncate px-2 py-1.5 text-left text-sm" onClick={() => start(c.id)}>{c.title}</button>
            <button className="p-2 text-muted" aria-label={`Delete ${c.title}`} onClick={async () => { if (await confirm("Delete this conversation?")) { if (await act(() => api(`/conversations/${c.id}`, "DELETE"), "Deleted") && conv === c.id) start(null); } }}><Trash2 size={13} /></button>
          </div>)}</>}</Load>
      </aside>
      <section className="card h-[70dvh] min-w-0 p-4"><Chat key={fresh + ":" + (initial || "")} conversationId={conv} onConversation={setConv} initial={initial} /></section>
    </div>
  </Page>;
}
