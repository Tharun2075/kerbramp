// The real counter with a clock the test can move and faults it can switch on.
import { Counter as Real } from "../../counter/index.js";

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
  async book(units) {
    if (this.mode === "book-throw") throw new Error("broken");
    if (this.mode === "book-slow") await new Promise((done) => setTimeout(done, 3000));
    return super.book(units);
  }
  units(n) { this.sql.exec("INSERT INTO totals (day, kind, n) VALUES (?, 'units', ?) ON CONFLICT (day, kind) DO UPDATE SET n = excluded.n", new Date(this.now()).toISOString().slice(0, 10), n); }
}
export default { fetch: () => new Response("not found", { status: 404 }) };
