import { createServerFn } from "@tanstack/react-start";
import { useSession } from "@tanstack/react-start/server";
import { createHash, timingSafeEqual } from "node:crypto";
import { isValidCalendarRange } from "./calendar-schedule";

type AdminSession = { admin?: boolean };

const cfg = () => ({
  password: process.env["ADMIN_SESSION_SECRET"]!,
  name: "ytc-admin",
  maxAge: 60 * 60 * 24 * 365 * 5, // 5 years
  cookie: { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" },
});

function matches(a: string, b: string) {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}

export const unlockAdmin = createServerFn({ method: "POST" })
  .inputValidator((d: { key: string }) => ({ key: String(d?.key ?? "").slice(0, 500) }))
  .handler(async ({ data }) => {
    const expected = process.env["ADMIN_ACCESS_KEY"];
    if (!expected || !data.key || !matches(data.key, expected)) return { ok: false as const };
    const s = await useSession<AdminSession>(cfg());
    await s.update({ admin: true });
    return { ok: true as const };
  });

export const isAdmin = createServerFn({ method: "GET" }).handler(async () => {
  if (!process.env["ADMIN_SESSION_SECRET"]) return { admin: false };
  const s = await useSession<AdminSession>(cfg());
  return { admin: !!s.data.admin };
});

export type AdminPastBooking = {
  starts_at: string;
  level: "total_beginner" | "beginner" | "intermediate" | "advanced";
  venue: "alemannia" | "longline";
  first_name: string;
  last_initials: string;
  photo_url: string | null;
  confirmed: boolean;
};

/** Past player bubbles are private to the coach and fetched only for a navigated calendar range. */
export const adminPastBookings = createServerFn({ method: "POST" })
  .inputValidator((input: { from: string; to: string }) => {
    const from = String(input?.from ?? "");
    const to = String(input?.to ?? "");
    const fromMs = Date.parse(from);
    const toMs = Date.parse(to);
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || !isValidCalendarRange(from, to)) {
      throw new Error("Invalid calendar range");
    }
    return { from, to };
  })
  .handler(async ({ data }): Promise<AdminPastBooking[]> => {
    await assertAdmin();
    const now = new Date().toISOString();
    if (data.from >= now) return [];
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin
      .from("bookings")
      .select("starts_at,level,first_name,last_name,photo_url,confirmed_at,venue")
      .gte("starts_at", data.from)
      .lt("starts_at", data.to < now ? data.to : now)
      .is("cancelled_at", null)
      .order("starts_at");
    if (error) throw new Error("Couldn't load past bookings");
    return (rows ?? []).map((row) => ({
      starts_at: row.starts_at,
      level: row.level,
      venue: row.venue === "longline" ? "longline" : "alemannia",
      first_name: row.first_name,
      last_initials: row.last_name.slice(0, 2).toUpperCase(),
      photo_url: row.photo_url,
      confirmed: row.confirmed_at !== null,
    }));
  });

async function assertAdmin() {
  if (!process.env["ADMIN_SESSION_SECRET"]) throw new Error("Forbidden");
  const s = await useSession<AdminSession>(cfg());
  if (!s.data.admin) throw new Error("Forbidden");
}

/** Admin: every student account with its credit balance. */
export const adminListStudents = createServerFn({ method: "POST" }).handler(async () => {
  await assertAdmin();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: users, error } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw new Error(error.message);
  const { data: credits } = await supabaseAdmin.from("student_credits").select("user_id, balance_cents");
  const bal = new Map((credits ?? []).map((c) => [c.user_id, c.balance_cents]));
  return users.users
    .map((u) => {
      const m = (u.user_metadata ?? {}) as Record<string, unknown>;
      return {
        id: u.id,
        email: u.email ?? "",
        name: `${String(m["first_name"] ?? "")} ${String(m["last_name"] ?? "")}`.trim(),
        balance_cents: bal.get(u.id) ?? 0,
      };
    })
    .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));
});

/** Admin: add (or remove, if negative) credits on a student account. */
export const adminAdjustCredits = createServerFn({ method: "POST" })
  .inputValidator((d: { userId: string; amountCents: number; note?: string }) => {
    const userId = String(d?.userId ?? "");
    const amountCents = Math.trunc(Number(d?.amountCents));
    if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("Invalid student");
    if (!Number.isFinite(amountCents) || amountCents === 0 || Math.abs(amountCents) > 100000) throw new Error("Invalid amount");
    return { userId, amountCents, note: String(d?.note ?? "").slice(0, 200) };
  })
  .handler(async ({ data }) => {
    await assertAdmin();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const reason = data.note || (data.amountCents > 0 ? "Credit added by coach" : "Adjustment by coach");
    const { data: balance, error } = await supabaseAdmin.rpc("apply_credit", {
      _user_id: data.userId,
      _amount_cents: data.amountCents,
      _reason: reason,
    });
    if (error) throw new Error(error.message);
    return { balance_cents: balance as number };
  });

export type AdminCreditDashboardStudent = {
  id: string;
  name: string;
  email: string;
  top_up_count: number;
  last_top_up_at: string;
  last_top_up_reason: string;
  total_added_cents: number;
  balance_cents: number;
};

/** Admin: aggregated credit history, returned only after the coach session is verified. */
export const adminCreditDashboard = createServerFn({ method: "POST" }).handler(async (): Promise<AdminCreditDashboardStudent[]> => {
  await assertAdmin();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [{ data: users, error: usersError }, { data: transactions, error: transactionsError }, { data: credits, error: creditsError }] = await Promise.all([
    supabaseAdmin.auth.admin.listUsers({ perPage: 1000 }),
    supabaseAdmin.from("credit_transactions").select("user_id,amount_cents,reason,created_at").order("created_at", { ascending: false }),
    supabaseAdmin.from("student_credits").select("user_id,balance_cents"),
  ]);
  if (usersError) throw new Error(usersError.message);
  if (transactionsError) throw new Error(transactionsError.message);
  if (creditsError) throw new Error(creditsError.message);

  const totals = new Map<string, { count: number; added: number; lastAt: string; lastReason: string }>();
  for (const transaction of transactions ?? []) {
    if (transaction.amount_cents <= 0) continue;
    const current = totals.get(transaction.user_id) ?? { count: 0, added: 0, lastAt: transaction.created_at, lastReason: transaction.reason };
    current.count += 1;
    current.added += transaction.amount_cents;
    if (transaction.created_at >= current.lastAt) {
      current.lastAt = transaction.created_at;
      current.lastReason = transaction.reason;
    }
    totals.set(transaction.user_id, current);
  }
  const balances = new Map((credits ?? []).map((credit) => [credit.user_id, credit.balance_cents]));

  return users.users.flatMap((user) => {
    const total = totals.get(user.id);
    if (!total) return [];
    const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
    return [{
      id: user.id,
      email: user.email ?? "",
      name: `${String(metadata["first_name"] ?? "")} ${String(metadata["last_name"] ?? "")}`.trim(),
      top_up_count: total.count,
      last_top_up_at: total.lastAt,
      last_top_up_reason: total.lastReason,
      total_added_cents: total.added,
      balance_cents: balances.get(user.id) ?? 0,
    }];
  }).sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));
});
