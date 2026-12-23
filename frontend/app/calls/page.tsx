"use client";
import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { api, fromInput, listen, nice, speak, toInput, type Any } from "@/lib/api";
import { Empty, Field, Load, Modal, Page, Select, useApp, useData } from "@/components/ui";

export default function Calls() {
  const { me, setMe, act, confirm, toast } = useApp();
  const q = useData<Any[]>("/calls");
  const [form, setForm] = useState<Any>({ title: "", when: "" }), [view, setView] = useState<Any | null>(null);
  const [voices, setVoices] = useState<string[]>([]), [prefs, setPrefs] = useState<Any>(me);
  const [stop, setStop] = useState<(() => void) | null>(null), [heard, setHeard] = useState(""), [log, setLog] = useState<string[]>([]), [busy, setBusy] = useState(false);
  const said = useRef(""), conv = useRef<number | null>(null);
  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const load = () => setVoices(speechSynthesis.getVoices().map((v) => v.name));
    load(); speechSynthesis.onvoiceschanged = load;
  }, []);

  const ask = async (text: string) => {
    setBusy(true);
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, conversation_id: conv.current }) });
      if (!res.ok) throw new Error("The assistant did not respond");
      const events = (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
      const reply = events.filter((e) => e.type === "token").map((e) => e.text).join("");
      conv.current = events.find((e) => e.type === "done")?.conversation_id ?? conv.current;
      setLog((l) => [...l, `You: ${text}`, `LifePilot: ${reply}`]); speak(reply, me);
    } catch (e: any) { toast(e.message, true); }
    setBusy(false);
  };
  const talk = () => {
    if (stop) return stop();
    said.current = "";
    const s = listen(me.language, (t) => { said.current = t; setHeard(t); }, (err) => {
      setStop(null); setHeard(""); if (err) toast(err, true); else if (said.current) ask(said.current); });
    if (!s) toast("Voice input needs Chrome, Edge or Safari. Type below instead.", true); else setStop(() => s);
  };
  const savePrefs = async (patch: Any) => {
    const next = { ...prefs, ...patch }; setPrefs(next);
    const { id, email, ...payload } = next;
    await act(async () => setMe(await api("/me", "PUT", payload)), "Preferences saved");
  };
  const list = (title: string, rows: Any[], upcoming: boolean) => <section className="card p-4"><h2 className="mb-2 font-semibold">{title}</h2>
    {rows.length ? <ul className="space-y-2">{rows.map((c) => <li key={c.id} className="flex flex-wrap items-center gap-2 text-sm">
      <span className="flex-1">{c.title}<span className="block text-xs text-muted">{nice(c.when, me.timezone)} · {c.status.replace(/_/g, " ")} {c.detail}</span></span>
      {upcoming ? <button className="btn" onClick={() => setForm({ id: c.id, title: c.title, when: c.when })}>Reschedule</button> : <button className="btn" onClick={() => setView(c)}>Transcript</button>}
      <button className="btn btn-danger" onClick={async () => (await confirm(upcoming ? "Cancel this call?" : "Delete this record?")) && act(() => api(`/calls/${c.id}`, "DELETE"), upcoming ? "Call cancelled" : "Deleted")}>{upcoming ? "Cancel call" : "Delete"}</button></li>)}</ul>
      : <Empty>{upcoming ? "No calls scheduled." : "No call history yet."}</Empty>}</section>;

  return <Page title="Calls & Voice" sub="Voice runs in your browser. Real phone calls need telephony credentials on the server.">
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="card flex flex-col items-center gap-3 p-6">
        <button onClick={talk} disabled={busy} aria-pressed={!!stop} aria-label={stop ? "Stop listening" : "Start talking"}
          className={`grid size-28 place-items-center rounded-full border border-line transition ${stop ? "animate-pulse bg-accent text-on-accent" : "bg-raised"}`}>{stop ? <Square size={30} /> : <Mic size={34} />}</button>
        <p className="text-sm text-muted">{busy ? "Thinking…" : stop ? heard || "Listening…" : "Tap and speak"}</p>
        <form className="flex w-full gap-2" onSubmit={(e) => { e.preventDefault(); const i = e.currentTarget.elements.namedItem("t") as HTMLInputElement; if (i.value.trim()) ask(i.value); i.value = ""; }}>
          <input name="t" data-ask className="input" placeholder="Or type to the voice assistant" aria-label="Type to voice assistant" /><button className="btn" disabled={busy}>Send</button></form>
        {log.length > 0 && <div className="max-h-40 w-full overflow-auto whitespace-pre-line text-sm">{log.join("\n")}</div>}
        {log.length > 0 && <p className="text-xs text-muted">Actions needing approval appear in the Assistant.</p>}
      </section>
      <section className="card space-y-3 p-4"><h2 className="font-semibold">Schedule a call</h2>
        <form className="space-y-2" onSubmit={async (e) => { e.preventDefault();
          const when = String(form.when).includes("Z") || String(form.when).includes("+") ? form.when : fromInput(form.when, me.timezone);
          if (!me.permissions.calls) return toast("Turn on call permission first", true);
          if (await confirm(`Schedule “${form.title}” for ${nice(when, me.timezone)}?`) && await act(() => api(form.id ? `/calls/${form.id}` : "/calls", form.id ? "PUT" : "POST", { title: form.title, when }), "Call scheduled")) setForm({ title: "", when: "" }); }}>
          <Field label="Purpose"><input className="input" required maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <Field label="When"><input type="datetime-local" required className="input" value={form.when.includes("Z") || form.when.includes("+") ? toInput(form.when, me.timezone) : form.when} onChange={(e) => setForm({ ...form, when: e.target.value })} /></Field>
          <button className="btn btn-primary">{form.id ? "Save new time" : "Schedule call"}</button></form>
        <hr className="border-line" /><h2 className="font-semibold">Voice and permissions</h2>
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={prefs.permissions.calls} onChange={(e) => savePrefs({ permissions: { ...prefs.permissions, calls: e.target.checked } })} />Allow LifePilot to call me</label>
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={prefs.speak_replies} onChange={(e) => savePrefs({ speak_replies: e.target.checked })} />Read assistant replies aloud</label>
        <Field label="Voice"><Select label="Voice" value={prefs.voice} onChange={(v) => savePrefs({ voice: v })} options={[["", "Browser default"], ...voices.map((v) => [v, v] as [string, string])]} /></Field>
        <Field label={`Speed ${prefs.voice_rate}×`}><input type="range" min={0.5} max={2} step={0.1} className="w-full" value={prefs.voice_rate} onChange={(e) => setPrefs({ ...prefs, voice_rate: Number(e.target.value) })} onPointerUp={() => savePrefs({})} onKeyUp={() => savePrefs({})} /></Field>
        <button className="btn" onClick={() => speak(`Hello ${me.name}, this is how I sound.`, prefs)}>Test voice</button>
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); savePrefs({}); }}><Field label="Phone number (+country code)"><input className="input" pattern="\+[1-9]\d{6,14}" value={prefs.phone} onChange={(e) => setPrefs({ ...prefs, phone: e.target.value })} /></Field><button className="btn">Save</button></form>
      </section>
    </div>
    <Load q={q}>{(all) => <div className="grid gap-4 lg:grid-cols-2">{list("Upcoming calls", all.filter((c) => c.status === "scheduled").reverse(), true)}{list("Call history", all.filter((c) => c.status !== "scheduled"), false)}</div>}</Load>
    {view && <Modal title={`Transcript: ${view.title}`} onClose={() => setView(null)}>{view.transcript.length ? view.transcript.map((l: string, i: number) => <p key={i} className="text-sm">{l}</p>) : <Empty>No transcript. Phone calls do not record one.</Empty>}</Modal>}
  </Page>;
}
