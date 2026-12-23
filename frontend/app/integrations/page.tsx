"use client";
import { useState } from "react";
import { Download, Upload } from "lucide-react";
import { api, type Any } from "@/lib/api";
import { Load, Modal, Page, useApp, useData } from "@/components/ui";

const LABEL: Any = { configured: ["Configured", "text-cool"], available: ["Ready to use", "text-cool"], not_configured: ["Not configured", "text-warn"], unavailable: ["Not connected", "text-muted"] };

export default function Integrations() {
  const { act, toast } = useApp();
  const q = useData<Any[]>("/integrations");
  const [info, setInfo] = useState<Any | null>(null);
  const upload = async (file?: File) => {
    if (!file) return;
    const body = new FormData(); body.append("file", file);
    await act(async () => { const r = await api("/calendar/import", "POST", body); toast(`Imported ${r.added} event(s), skipped ${r.skipped} (recurring or unreadable)`); });
  };
  return <Page title="Integrations" sub="Status reflects what the server can really do.">
    <section className="card flex flex-wrap items-center gap-2 p-4"><p className="mr-auto text-sm">Move events to or from Google, Outlook or Apple Calendar.</p>
      <a className="btn" href="/api/calendar.ics" download><Download size={14} /> Export .ics</a>
      <label className="btn btn-primary cursor-pointer"><Upload size={14} /> Import .ics<input type="file" accept=".ics" className="sr-only" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} /></label></section>
    <Load q={q}>{(list) => <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{list.map((i) => <button key={i.name} className="card p-4 text-left" onClick={() => setInfo(i)}>
      <p className="font-medium">{i.name}</p><p className={`text-xs ${LABEL[i.status][1]}`}>● {LABEL[i.status][0]}</p><p className="mt-2 text-xs text-muted">View permissions</p></button>)}</div>}</Load>
    {info && <Modal title={info.name} onClose={() => setInfo(null)}><p className="text-sm">{info.detail}</p><p className="text-sm text-muted"><b>Data and permissions:</b> {info.permission}</p></Modal>}
  </Page>;
}
