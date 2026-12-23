export type Any = Record<string, any>;

export async function api<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  const res = await fetch("/api" + path, {
    method, body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    headers: body === undefined || form ? undefined : { "Content-Type": "application/json" },
  });
  if (!res.ok) throw new Error(await errorText(res));
  return res.json();
}

export async function errorText(res: Response) {
  if (res.status === 401) window.dispatchEvent(new Event("lp:signed-out"));
  const data = await res.json().catch(() => null);
  const d = data?.detail;
  if (Array.isArray(d)) return d.map((e: Any) => `${e.loc?.at(-1) ?? "input"}: ${e.msg}`).join("; ");
  return d || `Request failed (${res.status})`;
}

/* Calendar maths uses "wall" dates: a Date whose local fields show the clock time in a given zone. */
export function toWall(iso: string | Date, zone: string) {
  const p: Any = {};
  new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
    .formatToParts(new Date(iso)).forEach((x) => (p[x.type] = Number(x.value)));
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}
export function fromWall(wall: Date, zone: string) {
  let t = wall.getTime();
  for (let i = 0; i < 2; i++) t += wall.getTime() - toWall(new Date(t), zone).getTime();
  return new Date(t);
}
const pad = (n: number) => String(n).padStart(2, "0");
export const toInput = (iso: string | null | undefined, zone: string) => {
  if (!iso) return "";
  const d = toWall(iso, zone);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const fromInput = (v: string, zone: string) => (v ? fromWall(new Date(v), zone).toISOString() : null);
export const nice = (iso: string, zone: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) =>
  new Intl.DateTimeFormat(undefined, { ...opts, timeZone: zone }).format(new Date(iso));

export function speak(text: string, me: Any) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = me.voice_rate || 1;
  const v = speechSynthesis.getVoices().find((x) => x.name === me.voice);
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}
export const LANGS: Record<string, string> = { English: "en-US", Urdu: "ur-PK", Arabic: "ar-SA", Hindi: "hi-IN", Spanish: "es-ES", French: "fr-FR", German: "de-DE" };
/** Returns a stop function, or null when the browser lacks speech recognition. */
export function listen(lang: string, onText: (t: string) => void, onEnd: (error?: string) => void) {
  const R = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!R) return null;
  const r = new R();
  r.lang = LANGS[lang] || "en-US";
  let error: string | undefined;
  r.onresult = (e: any) => onText(Array.from(e.results).map((x: any) => x[0].transcript).join(" "));
  r.onerror = (e: any) => (error = e.error === "not-allowed" ? "Microphone access was denied" : `Voice input failed: ${e.error}`);
  r.onend = () => onEnd(error);
  r.start();
  return () => r.stop();
}
