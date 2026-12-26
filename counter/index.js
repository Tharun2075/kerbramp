// The one usage counter for all visitors. One instance ("global"), SQLite storage.
// Check and add happen in one synchronous stretch, so two calls cannot both take the last slot.
import { DurableObject } from "cloudflare:workers";
import { network } from "./network.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const LIMITS = {
  runsPerVisitorHour: 20,
  runsPerDay: 300,
  callsPerRun: 8,
  runWindow: 10 * MINUTE,
  // Several people can share one office or college address, so pictures get more room than pages.
  fetchesPerVisitorHour: { page: 120, image: 600 },
  fetchesPerDay: { page: 1500, image: 6000 },
  // The host gives the whole account 10,000 free units a day and stops late, so we stop first.
  unitsPerDay: 9000,
  // Our own tests stop here. What is left belongs to visitors.
  unitsPerDayTester: 7000,
  // One stranger cannot use up the day for the others. Ten full runs fit, for people who share one address.
  unitsPerVisitorDay: 3400,
};

const dayName = (ms) => new Date(ms).toISOString().slice(0, 10);
const unitsOf = (visitor) => `units of ${visitor}`;

export class Counter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS salts (day TEXT PRIMARY KEY, salt TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS runs (id TEXT NOT NULL, visitor TEXT NOT NULL, at INTEGER NOT NULL, calls INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS runs_at ON runs (at);
      CREATE TABLE IF NOT EXISTS hits (kind TEXT NOT NULL, visitor TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS hits_at ON hits (at);
      CREATE INDEX IF NOT EXISTS hits_visitor ON hits (visitor, kind, at);
      CREATE TABLE IF NOT EXISTS totals (day TEXT NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, kind));
      CREATE TABLE IF NOT EXISTS bookings (id TEXT PRIMARY KEY, day TEXT NOT NULL, units INTEGER NOT NULL, visitor TEXT NOT NULL);
    `);
  }

  now() { return Date.now(); }

  ping() { return this.sql.exec("SELECT 1 AS ok").one().ok; }

  // kind: "run" | "page" | "image". Answers {ok:true} or {ok:false, reason}.
  async take({ kind, ip, run, skipVisitor = false, books = false }) {
    if (!["run", "page", "image"].includes(kind)) throw new Error("unknown kind");
    // The switch for every address at once: only the exact word "on" lets an AI call through.
    // An older copy of the site that does not book its units is refused too.
    if (kind === "run" && (this.env.AI_CALLS !== "on" || books !== true)) return { ok: false, reason: "off" };
    const now = this.now();
    ip = network(ip);
    // Yesterday's salt is looked at too, so midnight does not hand out a second hour.
    const today = await digest(ip, this.#salt(dayName(now)));
    const oldSalt = this.sql.exec("SELECT salt FROM salts WHERE day = ?", dayName(now - DAY)).toArray()[0];
    const before = oldSalt ? await digest(ip, oldSalt.salt) : today;
    // No await below this line.
    return kind === "run"
      ? this.#takeRun(now, today, before, String(run), skipVisitor === true)
      : this.#takeFetch(now, today, before, kind, skipVisitor === true);
  }

  // Before each call to the host's model: books the most units it can cost, or refuses.
  // Gives an id, with which the real cost is told afterwards.
  async book({ units, ip, tester = false }) {
    if (this.env.AI_CALLS !== "on") return { ok: false, reason: "off" };
    if (!Number.isInteger(units) || units < 1) throw new Error("bad units");
    // An older copy of the site names no visitor. It gets no booking, so it makes no call.
    if (typeof ip !== "string" || !ip) return { ok: false, reason: "off" };
    const day = dayName(this.now());
    // A new day has a new salt, so at midnight a visitor starts again. Our own tests count for no visitor.
    const visitor = tester === true ? "" : await digest(network(ip), this.#salt(day));
    // No await below this line.
    const used = (kind) => this.sql.exec("SELECT n FROM totals WHERE day = ? AND kind = ?", day, kind).toArray()[0]?.n ?? 0;
    if (used("units") + units > (visitor ? LIMITS.unitsPerDay : LIMITS.unitsPerDayTester)) return { ok: false, reason: "units" };
    if (visitor && used(unitsOf(visitor)) + units > LIMITS.unitsPerVisitorDay) return { ok: false, reason: "visitor" };
    for (const kind of visitor ? ["units", unitsOf(visitor)] : ["units"]) {
      this.sql.exec("INSERT INTO totals (day, kind, n) VALUES (?, ?, ?) ON CONFLICT (day, kind) DO UPDATE SET n = n + excluded.n", day, kind, units);
    }
    const id = crypto.randomUUID();
    this.sql.exec("INSERT INTO bookings (id, day, units, visitor) VALUES (?, ?, ?, ?)", id, day, units, visitor);
    return { ok: true, id };
  }

  // After the call: the real cost takes the place of the booked one. Never told means the booking stays.
  // What was booked is read here, never taken from the caller. An unknown id, or one settled before, changes nothing.
  settle({ id, used }) {
    if (!Number.isInteger(used) || used < 1) throw new Error("bad units");
    const booked = this.sql.exec("DELETE FROM bookings WHERE id = ? RETURNING day, units, visitor", String(id)).toArray()[0];
    if (!booked) return;
    this.sql.exec("UPDATE totals SET n = n - ? + ? WHERE day = ? AND kind IN ('units', ?)", booked.units, used, booked.day, unitsOf(booked.visitor));
  }

  #salt(day) {
    const row = this.sql.exec("SELECT salt FROM salts WHERE day = ?", day).toArray()[0];
    if (row) return row.salt;
    const salt = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    this.sql.exec("INSERT INTO salts (day, salt) VALUES (?, ?)", day, salt);
    return salt;
  }

  #takeRun(now, today, before, id, skipVisitor) {
    const known = this.sql.exec(
      "SELECT rowid AS row, calls FROM runs WHERE at > ? AND id = ? AND visitor IN (?, ?) ORDER BY at DESC LIMIT 1",
      now - LIMITS.runWindow, id, today, before,
    ).toArray()[0];
    if (known) {
      if (known.calls >= LIMITS.callsPerRun) return { ok: false, reason: "run" };
      this.sql.exec("UPDATE runs SET calls = calls + 1 WHERE rowid = ?", known.row);
      this.#clean(now);
      return { ok: true };
    }
    const midnight = Date.parse(dayName(now) + "T00:00:00Z");
    if (this.#count("SELECT COUNT(*) AS n FROM runs WHERE at >= ?", midnight) >= LIMITS.runsPerDay) {
      return { ok: false, reason: "day" };
    }
    if (!skipVisitor && this.#count(
      "SELECT COUNT(*) AS n FROM runs WHERE at > ? AND visitor IN (?, ?)", now - HOUR, today, before,
    ) >= LIMITS.runsPerVisitorHour) return { ok: false, reason: "visitor" };
    this.sql.exec("INSERT INTO runs (id, visitor, at, calls) VALUES (?, ?, ?, 1)", id, today, now);
    this.#clean(now);
    return { ok: true };
  }

  #takeFetch(now, today, before, kind, skipVisitor) {
    const day = dayName(now);
    const total = this.sql.exec("SELECT n FROM totals WHERE day = ? AND kind = ?", day, kind).toArray()[0]?.n ?? 0;
    if (total >= LIMITS.fetchesPerDay[kind]) return { ok: false, reason: "day" };
    if (!skipVisitor && this.#count(
      "SELECT COUNT(*) AS n FROM hits WHERE at > ? AND kind = ? AND visitor IN (?, ?)", now - HOUR, kind, today, before,
    ) >= LIMITS.fetchesPerVisitorHour[kind]) return { ok: false, reason: "visitor" };
    this.sql.exec("INSERT INTO hits (kind, visitor, at) VALUES (?, ?, ?)", kind, today, now);
    this.sql.exec("INSERT INTO totals (day, kind, n) VALUES (?, ?, 1) ON CONFLICT (day, kind) DO UPDATE SET n = n + 1", day, kind);
    this.#clean(now);
    return { ok: true };
  }

  #count(query, ...values) { return this.sql.exec(query, ...values).one().n; }

  #clean(now) {
    this.sql.exec("DELETE FROM runs WHERE at < ?", now - DAY);
    this.sql.exec("DELETE FROM hits WHERE at < ?", now - DAY);
    this.sql.exec("DELETE FROM totals WHERE day < ?", dayName(now));
    this.sql.exec("DELETE FROM bookings WHERE day < ?", dayName(now));
    this.sql.exec("DELETE FROM salts WHERE day < ?", dayName(now - DAY));
  }
}

async function digest(ip, salt) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + "|" + ip));
  return [...new Uint8Array(bytes)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export default { fetch() { return new Response("not found", { status: 404 }); } };
