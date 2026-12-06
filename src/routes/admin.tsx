import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";

import { adminCreditDashboard, type AdminCreditDashboardStudent } from "@/lib/admin.functions";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Coach credit dashboard — Youpi Tennis Club" },
      { name: "description", content: "Private read-only summary of student credit top-ups and balances." },
      { name: "robots", content: "noindex, nofollow" },
      { property: "og:title", content: "Coach credit dashboard — Youpi Tennis Club" },
      { property: "og:description", content: "Private read-only summary of student credit top-ups and balances." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminDashboard,
});

const euros = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });
const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", day: "2-digit", month: "short", year: "numeric" });

function AdminDashboard() {
  const [students, setStudents] = useState<AdminCreditDashboardStudent[] | null>(null);
  const [denied, setDenied] = useState(false);
  const [query, setQuery] = useState("");
  const requested = useRef(false);

  useEffect(() => {
    if (requested.current) return;
    requested.current = true;
    let active = true;
    adminCreditDashboard()
      .then((result) => {
        if (active) setStudents(result);
      })
      .catch(() => {
        if (active) setDenied(true);
      });
    return () => { active = false; };
  }, []);

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    return (students ?? []).filter((student) => `${student.name} ${student.email}`.toLowerCase().includes(search));
  }, [query, students]);

  const totalAdded = (students ?? []).reduce((sum, student) => sum + student.total_added_cents, 0);
  const totalBalance = (students ?? []).reduce((sum, student) => sum + student.balance_cents, 0);

  return (
    <main className="min-h-screen bg-background text-ink">
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link to="/" className="flex min-w-0 items-center gap-2 font-display text-base uppercase sm:text-2xl">
            <span className="ball-spin inline-block h-7 w-7 shrink-0 rounded-full bg-ball shadow-inner" />
            <span className="min-w-0 break-words">Coach dashboard</span>
          </Link>
          <Link to="/book" className="shrink-0 rounded-full border-2 border-ink/15 px-4 py-2.5 text-sm font-semibold transition hover:bg-muted">
            ← Booking
          </Link>
        </div>
      </header>

      <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12">
        <h1 className="font-display text-3xl uppercase sm:text-5xl">Student credits</h1>
        <p className="mt-3 text-sm text-muted-foreground sm:text-base">Read-only credit history. Data loads once when this page opens.</p>

        {denied ? (
          <div className="mt-8 rounded-2xl border-2 border-ink/10 bg-card p-6">
            <h2 className="font-display text-xl uppercase">Coach access required</h2>
            <p className="mt-2 text-sm text-muted-foreground">Use your existing private coach access link, then reopen this page. No student data is available without coach access.</p>
          </div>
        ) : !students ? (
          <p className="mt-8 text-muted-foreground">Loading credit summary…</p>
        ) : (
          <>
            <div className="mt-8 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border-2 border-ink/10 bg-card p-5">
                <div className="text-sm text-muted-foreground">Students with a top-up</div>
                <div className="mt-1 font-display text-3xl">{students.length}</div>
              </div>
              <div className="rounded-2xl border-2 border-ink/10 bg-card p-5">
                <div className="text-sm text-muted-foreground">Total added</div>
                <div className="mt-1 font-display text-3xl">{euros.format(totalAdded / 100)}</div>
              </div>
              <div className="rounded-2xl border-2 border-ink/10 bg-card p-5">
                <div className="text-sm text-muted-foreground">Total remaining balance</div>
                <div className="mt-1 font-display text-3xl">{euros.format(totalBalance / 100)}</div>
              </div>
            </div>

            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name or email"
              aria-label="Search students by name or email"
              className="mt-6 w-full rounded-full border-2 border-ink/15 bg-background px-4 py-2.5 text-sm sm:max-w-md"
            />

            <div className="mt-5 overflow-x-auto rounded-2xl border-2 border-ink/10 bg-card">
              <table className="w-full min-w-[70rem] border-collapse text-left text-sm">
                <caption className="sr-only">Student credit top-ups and current balances</caption>
                <thead className="bg-muted text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-3">Student</th>
                    <th scope="col" className="px-4 py-3">Email</th>
                    <th scope="col" className="px-4 py-3 text-right">Top-ups</th>
                    <th scope="col" className="px-4 py-3">Last top-up</th>
                    <th scope="col" className="px-4 py-3">Latest reason</th>
                    <th scope="col" className="px-4 py-3 text-right">Total added</th>
                    <th scope="col" className="px-4 py-3 text-right">Current balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.map((student) => (
                    <tr key={student.id}>
                      <td className="px-4 py-4 font-semibold">{student.name || "—"}</td>
                      <td className="px-4 py-4 break-all">{student.email}</td>
                      <td className="px-4 py-4 text-right">{student.top_up_count}</td>
                      <td className="px-4 py-4 whitespace-nowrap">{date.format(new Date(student.last_top_up_at))}</td>
                      <td className="px-4 py-4">{student.last_top_up_reason}</td>
                      <td className="px-4 py-4 text-right whitespace-nowrap">{euros.format(student.total_added_cents / 100)}</td>
                      <td className="px-4 py-4 text-right font-semibold whitespace-nowrap">{euros.format(student.balance_cents / 100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filtered.length === 0 && <p className="p-6 text-sm text-muted-foreground">No student found.</p>}
            </div>
          </>
        )}
      </section>
    </main>
  );
}
