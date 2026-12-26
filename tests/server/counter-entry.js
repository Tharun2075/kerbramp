// The real counter with a clock the test can move and faults it can switch on.
import { Counter as Real, LIMITS } from "../../counter/index.js";

export class Counter extends Real {
  shift = 0;
  mode = "";
  now() { return Date.now() + this.shift; }
  set(values) { Object.assign(this, values); }
  rows(table) { return this.sql.exec(`SELECT * FROM ${table}`).toArray(); }
  seed(count, at) {
    for (let i = 0; i < count; i++) this.sql.exec("INSERT INTO runs (id, visitor, at, calls) VALUES (?, 'someone', ?, 1)", `seed-${i}`, at);
  }
  total(kind, n) { this.sql.exec("UPDATE totals SET n = ? WHERE kind = ?", n, kind); }
  async take(slot) {
    if (this.mode === "throw") throw new Error("broken");
    if (this.mode === "slow") await new Promise((done) => setTimeout(done, 3000));
    return super.take(slot);
  }
  // "old" is the counter as it was before bookings had an id: it knows no visitor and trusts the numbers it is sent.
  async book(units) {
    if (this.mode === "old") {
      const day = new Date(this.now()).toISOString().slice(0, 10);
      const used = this.rows("totals").find((row) => row.day === day && row.kind === "units")?.n ?? 0;
      if (used + units.units > (units.tester === true ? 7000 : 9000)) return { ok: false, reason: "units" };
      this.units(used + units.units);
      return { ok: true, day };
    }
    if (this.mode === "book-throw") throw new Error("broken");
    if (this.mode === "book-slow") await new Promise((done) => setTimeout(done, 3000));
    return super.book(units);
  }
  settle(told) {
    if (this.mode !== "old") return super.settle(told);
    const { day, units, used } = told;
    if (![units, used].every((n) => Number.isInteger(n) && n > 0)) throw new Error("bad units");
    this.sql.exec("UPDATE totals SET n = n - ? + ? WHERE day = ? AND kind = 'units'", units, used, day);
  }
  // The day's units are gone; with all, so is every other place: pages, pictures and runs, for this visitor and for the day.
  async fill(ip, all) {
    this.sql.exec("DELETE FROM hits"); this.sql.exec("DELETE FROM runs"); this.sql.exec("DELETE FROM totals");
    this.units(LIMITS.unitsPerDay);
    if (!all) return;
    for (const kind of ["page", "image"]) {
      for (let i = 0; i < LIMITS.fetchesPerVisitorHour[kind]; i++) await super.take({ kind, ip });
      this.total(kind, LIMITS.fetchesPerDay[kind]);
    }
    for (let i = 0; i < LIMITS.runsPerVisitorHour; i++) await super.take({ kind: "run", ip, run: `full-${i}`, books: true });
    this.seed(LIMITS.runsPerDay, this.now());
  }
  units(n) { this.sql.exec("INSERT INTO totals (day, kind, n) VALUES (?, 'units', ?) ON CONFLICT (day, kind) DO UPDATE SET n = excluded.n", new Date(this.now()).toISOString().slice(0, 10), n); }
}
export default { fetch: () => new Response("not found", { status: 404 }) };
