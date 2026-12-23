"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, Brain, CalendarDays, CheckSquare, Home, Keyboard, Menu, MessageCircle, Moon, Phone, Plug, Search, Settings, Sun, Workflow, LogOut } from "lucide-react";
import { api, speak, nice, type Any } from "@/lib/api";
import { App, Field, Modal, useApp, useData } from "./ui";

export const NAV = [
  ["/", "Command Center", Home, "h"], ["/assistant", "Assistant", MessageCircle, "a"], ["/calendar", "Calendar", CalendarDays, "c"],
  ["/tasks", "Tasks & Goals", CheckSquare, "t"], ["/automations", "Automations", Workflow, "u"], ["/calls", "Calls & Voice", Phone, "v"],
  ["/memory", "Life Memory", Brain, "m"], ["/integrations", "Integrations", Plug, "i"], ["/settings", "Settings", Settings, "s"],
] as const;

export default function Shell({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Any | null | undefined>(undefined);
  const [offline, setOffline] = useState("");
  const [version, setVersion] = useState(0);
  const [toasts, setToasts] = useState<{ id: number; text: string; bad?: boolean }[]>([]);
  const [ask, setAsk] = useState<{ text: string; done: (v: boolean) => void } | null>(null);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const toast = useCallback((text: string, bad?: boolean) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, bad }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);
  const confirm = useCallback((text: string) => new Promise<boolean>((done) => setAsk({ text, done })), []);
  const act = useCallback(async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) toast(ok); refresh(); return true; }
    catch (e: any) { toast(e.message, true); return false; }
  }, [toast, refresh]);

  useEffect(() => {
    document.documentElement.dataset.theme = localStorage.getItem("lp-theme") || "dark";
    api("/me").then(setMe, (e) => { setMe(null); if (!/sign in/i.test(e.message)) setOffline("Cannot reach the LifePilot server."); });
    const out = () => setMe(null);
    window.addEventListener("lp:signed-out", out);
    return () => window.removeEventListener("lp:signed-out", out);
  }, []);

  // live updates
  const uid = me?.id;
  useEffect(() => {
    if (!uid) return;
    let ws: WebSocket, timer: any, closed = false;
    const connect = async () => {
      try {
        const { ticket } = await api("/ws-ticket");
        if (closed) return;
        const base = process.env.NEXT_PUBLIC_WS_URL || `${location.protocol === "https:" ? "wss" : "ws"}://${location.hostname}:8000`;
        ws = new WebSocket(`${base}/ws?ticket=${ticket}`);
        ws.onmessage = refresh;
        ws.onclose = () => { if (!closed) timer = setTimeout(connect, 5000); };
      } catch { timer = setTimeout(connect, 5000); }
    };
    connect();
    const poll = setInterval(refresh, 30000); // fallback if the socket is blocked
    return () => { closed = true; clearTimeout(timer); clearInterval(poll); ws?.close(); };
  }, [uid, refresh]);

  return <>
    {me === undefined ? <p className="p-10 text-muted" aria-busy="true">Starting LifePilot…</p>
      : me === null ? <Auth onIn={(m) => { setOffline(""); setMe(m); }} offline={offline} />
      : <App.Provider value={{ me, setMe, version, refresh, toast, confirm, act }}>
          <Frame>{children}</Frame>
          {ask && <Modal title="Please confirm" onClose={() => { ask.done(false); setAsk(null); }}>
            <p className="text-sm">{ask.text}</p>
            <div className="flex justify-end gap-2">
              <button className="btn" onClick={() => { ask.done(false); setAsk(null); }}>Keep it</button>
              <button className="btn btn-danger" onClick={() => { ask.done(true); setAsk(null); }}>Yes, continue</button>
            </div></Modal>}
        </App.Provider>}
    <div aria-live="polite" className="fixed bottom-20 right-4 z-50 space-y-2 md:bottom-4">
      {toasts.map((t) => <div key={t.id} className={`rise card max-w-sm px-4 py-2 text-sm ${t.bad ? "text-bad" : ""}`}>{t.text}</div>)}
    </div>
  </>;
}

function Frame({ children }: { children: ReactNode }) {
  const { me, setMe, version, toast, act } = useApp();
  const path = usePathname(), router = useRouter();
  const [menu, setMenu] = useState(false), [palette, setPalette] = useState(false), [help, setHelp] = useState(false), [bell, setBell] = useState(false);
  const [ringing, setRinging] = useState<Any | null>(null);
  const notes = useData<Any[]>("/notifications").data || [];
  const unread = notes.filter((n) => !n.read).length;
  const seen = useRef<number | null>(null), g = useRef(0);

  useEffect(() => { setMenu(false); setBell(false); }, [path]);
  useEffect(() => {
    if (!notes.length && seen.current === null) return;
    const top = notes[0]?.id || 0;
    if (seen.current !== null) notes.filter((n) => n.id > seen.current!).forEach((n) => {
      toast(n.title);
      if (n.kind === "call") setRinging(n);
      if (document.hidden && typeof Notification !== "undefined" && Notification.permission === "granted") new Notification(n.title, { body: n.body });
    });
    seen.current = top;
  }, [notes, toast, version]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette(true); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input,textarea,select,dialog")) return;
      if (e.key === "?") setHelp(true);
      else if (e.key === "/") { e.preventDefault(); (document.querySelector<HTMLInputElement>("[data-ask]"))?.focus(); }
      else if (e.key === "g") g.current = Date.now();
      else if (Date.now() - g.current < 1200) { const n = NAV.find((x) => x[3] === e.key); if (n) router.push(n[0]); g.current = 0; }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [router]);

  const theme = () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next; localStorage.setItem("lp-theme", next);
  };
  const links = (list: readonly (typeof NAV)[number][]) => list.map(([href, label, Icon]) =>
    <Link key={href} href={href} aria-current={path === href ? "page" : undefined}
      className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition ${path === href ? "bg-raised font-medium" : "text-muted hover:text-fg"}`}>
      <Icon size={17} className={path === href ? "text-accent" : ""} />{label}</Link>);

  return <div className="flex min-h-dvh">
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-1 border-r border-line p-4 md:flex">
      <div className="mb-5 flex items-center gap-2 px-2"><Logo /><span className="font-display text-2xl">LifePilot</span></div>
      <nav aria-label="Main" className="space-y-1">{links(NAV)}</nav>
      <button className="mt-auto flex items-center gap-2 px-3 text-xs text-muted" onClick={() => setHelp(true)}><Keyboard size={14} /> Shortcuts (?)</button>
    </aside>
    <div className="min-w-0 flex-1">
      <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-bg/80 px-4 py-2 backdrop-blur">
        <span className="md:hidden"><Logo /></span>
        <button className="btn min-w-0 flex-1 !justify-start text-muted md:max-w-sm" onClick={() => setPalette(true)}><Search size={15} /> Search <kbd className="ml-auto hidden text-xs sm:inline">Ctrl K</kbd></button>
        <span className="ml-auto" />
        <button className="btn relative" aria-label={`Notifications, ${unread} unread`} aria-expanded={bell}
          onClick={() => { setBell(!bell); if (!bell && unread) act(() => api("/notifications/read", "POST")); }}>
          <Bell size={16} />{unread > 0 && <span className="absolute -right-1 -top-1 rounded-full bg-accent px-1.5 text-[10px] text-on-accent">{unread}</span>}</button>
        <button className="btn" aria-label="Toggle light or dark theme" onClick={theme}><Sun size={16} className="hidden [[data-theme=light]_&]:block" /><Moon size={16} className="[[data-theme=light]_&]:hidden" /></button>
        <button className="btn" aria-label="Sign out" title={`Sign out ${me.name}`} onClick={async () => { await api("/auth/logout", "POST"); setMe(null as any); }}><LogOut size={16} /></button>
        {bell && <div className="card absolute right-3 top-12 max-h-96 w-80 overflow-auto !bg-panel p-2">
          {notes.length ? notes.map((n) => <div key={n.id} className="border-b border-line p-2 text-sm last:border-0"><b className="font-medium">{n.title}</b><p className="text-xs text-muted">{n.body} · {nice(n.created_at, me.timezone)}</p></div>)
            : <p className="p-3 text-sm text-muted">No notifications yet.</p>}</div>}
      </header>
      <main className="mx-auto max-w-6xl p-4 pb-28 md:p-8">{children}</main>
    </div>
    <nav aria-label="Mobile" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-panel/95 backdrop-blur md:hidden">
      {[...NAV.slice(0, 4)].map(([href, label, Icon]) => <Link key={href} href={href} className={`flex flex-col items-center py-2 text-[10px] ${path === href ? "text-accent" : "text-muted"}`}><Icon size={19} />{label.split(" ")[0]}</Link>)}
      <button className="flex flex-col items-center py-2 text-[10px] text-muted" onClick={() => setMenu(true)}><Menu size={19} />More</button>
    </nav>
    {menu && <Modal title="Menu" onClose={() => setMenu(false)}><nav>{links(NAV.slice(4))}</nav></Modal>}
    {palette && <Palette onClose={() => setPalette(false)} />}
    {help && <Modal title="Keyboard shortcuts" onClose={() => setHelp(false)}><ul className="space-y-1 text-sm">
      <li><b>Ctrl/⌘ K</b> search</li><li><b>/</b> focus Ask LifePilot</li><li><b>Esc</b> close dialog</li>
      {NAV.map((n) => <li key={n[0]}><b>g {n[3]}</b> {n[1]}</li>)}</ul></Modal>}
    {ringing && <Modal title="Incoming LifePilot call" onClose={() => setRinging(null)}>
      <p className="animate-pulse font-display text-3xl">{ringing.title.replace(/^Call: /, "")}</p><p className="text-sm text-muted">{ringing.body}</p>
      <div className="flex gap-2"><button className="btn btn-primary" onClick={() => {
        const line = ringing.title.replace(/^Call: /, ""); speak(`Hello ${me.name}. ${line}`, me);
        if (ringing.ref_id) act(() => api(`/calls/${ringing.ref_id}/transcript`, "PUT", { transcript: [`LifePilot: Hello ${me.name}. ${line}`] }), "Call saved to history");
        setRinging(null); }}>Answer</button><button className="btn btn-danger" onClick={() => setRinging(null)}>Dismiss</button></div></Modal>}
  </div>;
}

function Palette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState(""), [hits, setHits] = useState<Any[]>([]), [sel, setSel] = useState(0), [busy, setBusy] = useState(false);
  useEffect(() => {
    setSel(0);
    if (!q.trim()) { setHits([]); return; }
    setBusy(true);
    let live = true;
    const t = setTimeout(() => api("/search?q=" + encodeURIComponent(q)).then((h) => live && setHits(h)).finally(() => live && setBusy(false)), 200);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  const items = [
    ...(q.trim() ? [{ label: `Ask LifePilot: ${q}`, type: "Ask", page: "/assistant?q=" + encodeURIComponent(q) }] : []),
    ...hits, ...NAV.filter((n) => n[1].toLowerCase().includes(q.toLowerCase())).map((n) => ({ label: n[1], type: "Go to", page: n[0] })),
  ];
  const go = (i: Any) => { onClose(); router.push(i.page); };
  return <Modal title="Search and commands" onClose={onClose}>
    <input autoFocus className="input" placeholder="Search tasks, events, memory… or ask" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search"
      onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, items.length - 1)); }
        if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); } if (e.key === "Enter" && items[sel]) go(items[sel]); }} />
    <ul>{items.map((i, n) => <li key={n}><button onClick={() => go(i)} className={`flex w-full justify-between rounded-lg px-3 py-2 text-left text-sm ${n === sel ? "bg-raised" : ""}`}><span>{i.label}</span><span className="text-muted">{i.type}</span></button></li>)}</ul>
    {busy && <p className="text-xs text-muted">Searching…</p>}{!busy && q && !hits.length && <p className="text-xs text-muted">No saved items match.</p>}
  </Modal>;
}

export const Logo = () => <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden><circle cx="12" cy="12" r="11" fill="var(--accent)" /><path d="M6 16 18 6l-4 12-2.5-4.5Z" fill="var(--on-accent)" /></svg>;

function Auth({ onIn, offline }: { onIn: (m: Any) => void; offline: string }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [f, setF] = useState({ name: "", email: "", password: "" }), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("");
    try {
      onIn(await api("/auth/" + mode, "POST", mode === "login" ? { email: f.email, password: f.password }
        : { ...f, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
    } catch (err: any) { setError(err.message); }
    setBusy(false);
  };
  const input = (k: keyof typeof f, label: string, props: Any) =>
    <Field label={label}><input className="input" required value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...props} /></Field>;
  return <main className="grid min-h-dvh place-items-center p-4">
    <form onSubmit={submit} className="card rise w-full max-w-sm space-y-4 p-7">
      <Logo /><h1 className="font-display text-4xl">{mode === "login" ? "Welcome back." : "Take the controls."}</h1>
      <p className="text-sm text-muted">Your calendar, tasks and memory in one place.</p>
      {mode === "register" && input("name", "Name", { maxLength: 80, autoComplete: "name" })}
      {input("email", "Email", { type: "email", autoComplete: "email" })}
      {input("password", "Password (8+ characters)", { type: "password", minLength: 8, maxLength: 72, autoComplete: mode === "login" ? "current-password" : "new-password" })}
      {(error || offline) && <p role="alert" className="text-sm text-bad">{error || offline}</p>}
      <button className="btn btn-primary w-full" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</button>
      <button type="button" className="w-full text-sm text-muted underline" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>
        {mode === "login" ? "New here? Create an account" : "I already have an account"}</button>
    </form>
  </main>;
}
