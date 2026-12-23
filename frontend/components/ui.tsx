"use client";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { api, type Any } from "@/lib/api";

export type Ctx = {
  me: Any; setMe: (m: Any) => void; version: number; refresh: () => void;
  toast: (text: string, bad?: boolean) => void; confirm: (text: string) => Promise<boolean>;
  /** run a request, toast the outcome, refresh data. Resolves true on success. */
  act: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;
};
export const App = createContext<Ctx>(null!);
export const useApp = () => useContext(App);

export function useData<T = any>(path: string) {
  const { version } = useApp();
  const [state, set] = useState<{ data?: T; error?: string }>({});
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    api<T>(path).then((data) => live && set({ data }), (e) => live && set((s) => ({ ...s, error: e.message })));
    return () => { live = false; };
  }, [path, version, retry]);
  return { ...state, retry: () => { set({}); setRetry((n) => n + 1); } };
}

export function Load<T>({ q, children }: { q: { data?: T; error?: string; retry: () => void }; children: (d: T) => ReactNode }) {
  if (q.data !== undefined) return <>{children(q.data)}</>;
  if (q.error) return <div role="alert" className="card p-5 text-bad">{q.error} <button className="btn ml-2" onClick={q.retry}>Retry</button></div>;
  return <div aria-busy="true" aria-label="Loading" className="space-y-2">{[1, 2, 3].map((i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-raised" />)}</div>;
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="rounded-xl border border-dashed border-line p-5 text-center text-sm text-muted">{children}</p>;
export const Demo = ({ on }: { on?: boolean }) => on ? <span className="rounded border border-warn/50 px-1 text-[10px] uppercase text-warn">Demo</span> : null;

export function Page({ title, sub, actions, children }: { title: string; sub?: string; actions?: ReactNode; children: ReactNode }) {
  return <div className="rise space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="font-display text-4xl">{title}</h1>{sub && <p className="text-sm text-muted">{sub}</p>}</div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </header>{children}</div>;
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => e.target === ref.current && onClose()}
    className="rise m-auto w-[min(34rem,94vw)] rounded-2xl border border-line bg-panel p-0 text-fg backdrop:bg-black/60 backdrop:backdrop-blur-sm">
    <div className="max-h-[85dvh] space-y-4 overflow-auto p-5">
      <div className="flex items-center justify-between"><h2 className="text-lg font-semibold">{title}</h2>
        <button className="btn" aria-label="Close" onClick={onClose}><X size={15} /></button></div>
      {children}
    </div></dialog>;
}

export const Field = ({ label, children }: { label: string; children: ReactNode }) =>
  <label className="block space-y-1 text-xs font-medium text-muted"><span>{label}</span><span className="block text-fg">{children}</span></label>;

export function Select({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: (string | [string, string])[]; label: string }) {
  return <select aria-label={label} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
    {options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o[0].toUpperCase() + o.slice(1).replace(/_/g, " ")]; return <option key={v} value={v}>{l}</option>; })}
  </select>;
}

export const Tabs = ({ value, set, items }: { value: string; set: (v: any) => void; items: string[] }) =>
  <div role="tablist" className="inline-flex rounded-xl border border-line bg-panel p-1">
    {items.map((i) => <button key={i} role="tab" aria-selected={value === i} onClick={() => set(i)}
      className={`rounded-lg px-3 py-1 text-sm capitalize ${value === i ? "bg-raised font-medium" : "text-muted"}`}>{i}</button>)}
  </div>;
