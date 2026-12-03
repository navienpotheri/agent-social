/**
 * Spreadsheet cells for the phone: a small sheet of up to 26 columns and 50 rows, cells that hold a number, text or a formula (`=A1+B2*2`, `=SUM(A1:A5)`, `=AVERAGE(...)`, `=MIN`, `=MAX`, `=COUNT`, `=ROUND(x, n)`).
 * The formula reader is a small recursive-descent parser: it never evaluates text as code, loops are caught (a cell that depends on itself is `#CYCLE`), and an error is a value (`#DIV/0`, `#REF`, `#NAME`, `#VALUE`), as in a real sheet.
 */
export const MAX_COLS = 26, MAX_ROWS = 50, MAX_FORMULA = 120;
export type Cell = string; // what the agent typed: "12", "rent", "=A1+A2"
export interface Sheet { id: string; name: string; cells: Record<string, Cell> }

export const CELL_RE = /^([A-Z])([1-9][0-9]?)$/;
export const cellOk = (ref: string): boolean => { const m = CELL_RE.exec(ref); return !!m && Number(m[2]) <= MAX_ROWS; };
const colIndex = (c: string): number => c.charCodeAt(0) - 65;
const refOf = (col: number, row: number): string => `${String.fromCharCode(65 + col)}${row}`;
export type Value = number | string;
const isErr = (v: Value): v is string => typeof v === "string" && v.startsWith("#");

function rangeRefs(a: string, b: string): string[] | undefined {
  const m1 = CELL_RE.exec(a), m2 = CELL_RE.exec(b); if (!m1 || !m2) return undefined;
  const c1 = Math.min(colIndex(m1[1]!), colIndex(m2[1]!)), c2 = Math.max(colIndex(m1[1]!), colIndex(m2[1]!)), r1 = Math.min(Number(m1[2]), Number(m2[2])), r2 = Math.max(Number(m1[2]), Number(m2[2]));
  if (r2 > MAX_ROWS) return undefined;
  const out: string[] = []; for (let c = c1; c <= c2; c++) for (let r = r1; r <= r2; r++) out.push(refOf(c, r)); return out;
}

/** The value of one cell: a number, text, or an error such as `#DIV/0`. */
export function valueOf(sheet: Sheet, ref: string, stack: string[] = []): Value {
  if (stack.includes(ref)) return "#CYCLE";
  const raw = sheet.cells[ref]; if (raw === undefined || raw === "") return 0;
  if (!raw.startsWith("=")) { const n = Number(raw); return raw.trim() !== "" && Number.isFinite(n) ? n : raw; }
  return evalFormula(sheet, raw.slice(1), [...stack, ref]);
}

function evalFormula(sheet: Sheet, src: string, stack: string[]): Value {
  const toks = src.match(/\s*([A-Za-z][A-Za-z0-9]*|\d+(?:\.\d+)?|[-+*/(),:])/g)?.map((t) => t.trim()) ?? [];
  if (toks.join("") !== src.replace(/\s+/g, "")) return "#VALUE";
  let i = 0;
  const peek = (): string | undefined => toks[i];
  const num = (v: Value): number | string => (typeof v === "number" ? v : isErr(v) ? v : Number.isFinite(Number(v)) && String(v).trim() !== "" ? Number(v) : "#VALUE");
  const list = (a: string, b: string): Value[] | string => { const refs = rangeRefs(a, b); return refs ? refs.map((r) => valueOf(sheet, r, stack)) : "#REF"; };
  function expr(): number | string {
    let v = term(); if (typeof v === "string") return v;
    while (peek() === "+" || peek() === "-") { const op = toks[i++]!; const r = term(); if (typeof r === "string") return r; v = op === "+" ? v + r : v - r; }
    return v;
  }
  function term(): number | string {
    let v = factor(); if (typeof v === "string") return v;
    while (peek() === "*" || peek() === "/") { const op = toks[i++]!; const r = factor(); if (typeof r === "string") return r; if (op === "/" && r === 0) return "#DIV/0"; v = op === "*" ? v * r : v / r; }
    return v;
  }
  function factor(): number | string {
    const t = toks[i++]; if (t === undefined) return "#VALUE";
    if (t === "-") { const v = factor(); return typeof v === "string" ? v : -v; }
    if (t === "(") { const v = expr(); if (toks[i++] !== ")") return "#VALUE"; return v; }
    if (/^\d/.test(t)) return Number(t);
    if (toks[i] === "(") { // a function
      i++; const name = t.toUpperCase(); const nums: number[] = []; let err: string | undefined; let digits: number | undefined;
      const argument = (): void => {
        if (CELL_RE.test(toks[i] ?? "") && toks[i + 1] === ":" && CELL_RE.test(toks[i + 2] ?? "")) { const vs = list(toks[i]!, toks[i + 2]!); i += 3; if (typeof vs === "string") { err = vs; return; } for (const v of vs) { if (isErr(v)) { err = v; return; } if (typeof v === "number") nums.push(v); } return; }
        const v = expr(); if (typeof v === "string") { err = v; return; } nums.push(v);
      };
      if (peek() !== ")") for (;;) { argument(); if (err) return err; if (peek() === ",") { i++; continue; } break; }
      if (toks[i++] !== ")") return "#VALUE";
      if (!["SUM", "AVERAGE", "MIN", "MAX", "COUNT", "ROUND"].includes(name)) return "#NAME";
      if (name === "ROUND") { if (nums.length !== 2) return "#VALUE"; digits = Math.max(0, Math.min(6, Math.trunc(nums[1]!))); return Math.round(nums[0]! * 10 ** digits) / 10 ** digits; }
      if (name === "COUNT") return nums.length;
      if (!nums.length) return name === "SUM" ? 0 : "#DIV/0";
      return name === "SUM" ? nums.reduce((x, y) => x + y, 0) : name === "AVERAGE" ? nums.reduce((x, y) => x + y, 0) / nums.length : name === "MIN" ? Math.min(...nums) : Math.max(...nums);
    }
    if (CELL_RE.test(t)) { if (!cellOk(t)) return "#REF"; return num(valueOf(sheet, t, stack)); }
    return "#NAME";
  }
  const v = expr();
  if (typeof v !== "string" && i !== toks.length) return "#VALUE";
  if (typeof v === "number") return Math.round(v * 1e9) / 1e9;
  return v;
}

/** The sheet as a grid of shown values (rows up to the last used one). */
export function render(sheet: Sheet): { range: string; rows: Array<Record<string, Value>> } | { range: string; rows: [] } {
  const refs = Object.keys(sheet.cells).filter((r) => sheet.cells[r] !== ""); if (!refs.length) return { range: "empty", rows: [] };
  const cols = Math.max(...refs.map((r) => colIndex(r[0]!))), rows = Math.max(...refs.map((r) => Number(r.slice(1))));
  const out: Array<Record<string, Value>> = [];
  for (let r = 1; r <= rows; r++) { const line: Record<string, Value> = { row: r }; for (let c = 0; c <= cols; c++) { const ref = refOf(c, r); if (sheet.cells[ref] !== undefined && sheet.cells[ref] !== "") line[String.fromCharCode(65 + c)] = valueOf(sheet, ref); } out.push(line); }
  return { range: `A1:${refOf(cols, rows)}`, rows: out } as never;
}

/** The sheet as CSV (shown values). */
export function toCsv(sheet: Sheet): string {
  const refs = Object.keys(sheet.cells); if (!refs.length) return "";
  const cols = Math.max(...refs.map((r) => colIndex(r[0]!))), rows = Math.max(...refs.map((r) => Number(r.slice(1))));
  const q = (v: Value): string => { const t = String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const lines: string[] = []; for (let r = 1; r <= rows; r++) { const cells: string[] = []; for (let c = 0; c <= cols; c++) { const ref = refOf(c, r); cells.push(sheet.cells[ref] === undefined ? "" : q(valueOf(sheet, ref))); } lines.push(cells.join(",")); }
  return lines.join("\n");
}
