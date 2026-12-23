"use client";
import Link from "next/link";
import { useState } from "react";
import { api, LANGS, type Any } from "@/lib/api";
import { Field, Page, Select, useApp } from "@/components/ui";

export default function Settings() {
  const { me, setMe, act, confirm } = useApp();
  const [f, setF] = useState<Any>(me), [pw, setPw] = useState({ current: "", new: "" }), [del, setDel] = useState("");
  const set = (k: string, v: unknown) => setF({ ...f, [k]: v });
  const zones = Array.from(new Set([f.timezone, "UTC", ...((Intl as any).supportedValuesOf?.("timeZone") || [])])) as string[];
  const toggles = (key: "permissions" | "notifications", labels: [string, string][]) => labels.map(([k, l]) =>
    <label key={k} className="flex gap-2 text-sm"><input type="checkbox" checked={f[key][k]} onChange={(e) => set(key, { ...f[key], [k]: e.target.checked })} />{l}</label>);
  const section = (title: string, children: React.ReactNode) => <section className="card space-y-3 p-5"><h2 className="font-semibold">{title}</h2>{children}</section>;
  return <Page title="Settings & Security">
    <form className="grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); const { id, email, ...payload } = f;
      act(async () => { const m = await api("/me", "PUT", payload); setMe(m); setF(m); }, "Settings saved"); }}>
      {section("Profile", <><Field label="Name"><input className="input" required maxLength={80} value={f.name} onChange={(e) => set("name", e.target.value)} /></Field><p className="text-sm text-muted">{me.email}</p></>)}
      {section("Language and time zone", <><Field label="Language (voice and AI replies; the interface is English)"><Select label="Language" value={f.language} onChange={(v) => set("language", v)} options={Object.keys(LANGS).map((l) => [l, l])} /></Field>
        <Field label="Time zone"><Select label="Time zone" value={f.timezone} onChange={(v) => set("timezone", v)} options={zones.map((z) => [z, z])} /></Field></>)}
      {section("AI autonomy", <><Select label="Autonomy level" value={f.autonomy} onChange={(v) => set("autonomy", v)} options={[["ask", "Ask before every change"], ["balanced", "Balanced: ask before bulk and sensitive actions"], ["auto", "Automatic: ask only before sensitive actions"]]} />
        <p className="text-xs text-muted">Calls always need your approval.</p></>)}
      {section("Permissions", toggles("permissions", [["calendar", "Calendar"], ["tasks", "Tasks, goals and reminders"], ["memory", "Life Memory"], ["automations", "Automations"], ["calls", "Calls"]]))}
      {section("Notifications", <>{toggles("notifications", [["reminder", "Reminders"], ["automation", "Automations"], ["call", "Calls"]])}
        <button type="button" className="btn" onClick={() => typeof Notification === "undefined" ? alert("Not supported in this browser") : Notification.requestPermission().then((p) => alert("Desktop notifications: " + p))}>Enable desktop notifications</button></>)}
      {section("Connected accounts", <p className="text-sm">No third-party accounts are connected. <Link className="underline" href="/integrations">See integrations</Link>.</p>)}
      <div className="md:col-span-2"><button className="btn btn-primary">Save settings</button></div>
    </form>
    <div className="grid gap-4 md:grid-cols-2">
      {section("Password and sessions", <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await act(() => api("/auth/password", "POST", pw), "Password changed. Other sessions signed out.")) setPw({ current: "", new: "" }); }}>
        <Field label="Current password"><input type="password" required autoComplete="current-password" className="input" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
        <Field label="New password"><input type="password" required minLength={8} maxLength={72} autoComplete="new-password" className="input" value={pw.new} onChange={(e) => setPw({ ...pw, new: e.target.value })} /></Field>
        <div className="flex flex-wrap gap-2"><button className="btn">Change password</button>
          <button type="button" className="btn" onClick={async () => { if (await confirm("Sign out on every device, including this one?")) { await api("/auth/logout-all", "POST"); location.href = "/"; } }}>Sign out everywhere</button></div></form>)}
      {section("Privacy and data", <><a className="btn" href="/api/export" download>Export my data</a>
        <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await confirm("Permanently delete your account and all data?")) { if (await act(() => api("/me", "DELETE", { email: me.email, password: del }))) location.href = "/"; } }}>
          <Field label="Password, to delete your account"><input type="password" required className="input" value={del} onChange={(e) => setDel(e.target.value)} /></Field>
          <button className="btn btn-danger">Delete account</button></form></>)}
    </div>
  </Page>;
}
