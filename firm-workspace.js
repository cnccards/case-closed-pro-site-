// ---------------------------------------------------------------
// Defense counsel workspace: pure helpers. No database, no network,
// no Express. server.js calls these and keeps all access checks and
// writes in one place so they can be tested on their own.
// ---------------------------------------------------------------

// Fields a defense firm must never see. The carrier's reserves and
// reserve approvals are internal to the carrier. Everything else the
// firm needs to do its work (budget, tasks, dates, documents, updates
// the carrier chose to share) stays visible.
const RESERVE_KEY = /reserve/i;

export function stripForFirm(caseObj) {
  if (!caseObj || typeof caseObj !== 'object') return caseObj;
  const out = {};
  for (const [k, v] of Object.entries(caseObj)) {
    if (RESERVE_KEY.test(k)) continue;
    out[k] = v;
  }
  if (out.insurance && typeof out.insurance === 'object') {
    const ins = {};
    for (const [k, v] of Object.entries(out.insurance)) if (!RESERVE_KEY.test(k)) ins[k] = v;
    out.insurance = ins;
  }
  if (Array.isArray(out.updates)) {
    out.updates = out.updates.filter(u => u && u.visibility !== 'private' && u.type !== 'Internal');
  }
  return out;
}

// ---------- Budget ----------
export function budgetStatus(billing) {
  const budget = Number((billing && billing.budget) || 0);
  const billed = Number((billing && billing.totalBilled) || 0);
  if (!budget) return { budget: 0, billed, remaining: null, pct: null, level: 'none' };
  const pct = Math.round((billed / budget) * 1000) / 10;
  const level = pct >= 100 ? 'over' : pct >= 85 ? 'near' : 'ok';
  return { budget, billed, remaining: Math.round((budget - billed) * 100) / 100, pct, level };
}

// ---------- Bill parsing ----------
const HEADER_MAP = {
  date: ['date', 'entrydate', 'workdate', 'servicedate', 'linedate', 'lineitemdate', 'expensedate'],
  timekeeper: ['timekeeper', 'tk', 'attorney', 'biller', 'timekeepername', 'timekeeperid', 'lineitemtimekeeperid', 'timekeeperid'],
  task: ['task', 'taskcode', 'utbms', 'utbmstask', 'tasks', 'lineitemtaskcode', 'taskcodeid'],
  hours: ['hours', 'hrs', 'hour', 'units', 'quantity', 'qty', 'lineitemnumberofunits'],
  rate: ['rate', 'unitcost', 'lineitemunitcost'],
  amount: ['amount', 'total', 'fee', 'fees', 'value', 'lineitemtotal', 'lineitemtotalamount'],
  description: ['description', 'narrative', 'narrativetext', 'detail', 'work', 'lineitemdescription'],
};

function normHeader(h) { return String(h || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }

function mapHeaders(headers) {
  const idx = {};
  const norm = headers.map(normHeader);
  for (const [field, names] of Object.entries(HEADER_MAP)) {
    const i = norm.findIndex(h => names.includes(h));
    if (i >= 0) idx[field] = i;
  }
  return idx;
}

// Minimal CSV splitter that respects quoted fields and doubled quotes.
export function splitCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(x => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some(x => x.trim() !== '')) rows.push(row);
  return rows;
}

export function normDate(v) {
  const s = String(v || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return ok(m[1], m[2], m[3]);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return ok(m[3], m[1].padStart(2, '0'), m[2].padStart(2, '0'));
  return null;
  function ok(y, mo, d) {
    const dt = new Date(`${y}-${mo}-${d}T00:00:00Z`);
    if (isNaN(dt) || dt.toISOString().slice(0, 10) !== `${y}-${mo}-${d}`) return null;
    return `${y}-${mo}-${d}`;
  }
}

const num = v => {
  const n = Number(String(v == null ? '' : v).replace(/[$,\s]/g, ''));
  return isFinite(n) ? n : null;
};

// Parses CSV or LEDES 1998B text into line items. Returns { lines, format, errors }.
export function parseBillText(text, format) {
  const errors = [];
  const raw = String(text || '').replace(/\u0000/g, '');
  if (format === 'ledes' || /^LEDES1998B/i.test(raw.trim())) {
    const rows = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
      .filter(l => !/^LEDES1998B/i.test(l))
      .map(l => l.replace(/\[\]\s*$/, '').split('|'));
    if (rows.length < 2) return { lines: [], format: 'ledes', errors: ['The LEDES file has no line items.'] };
    const idx = mapHeaders(rows[0]);
    const lines = rows.slice(1).map(r => ({ date: r[idx.date], timekeeper: r[idx.timekeeper], task: r[idx.task], hours: r[idx.hours], rate: r[idx.rate], amount: r[idx.amount], description: r[idx.description] }));
    return finish(lines, 'ledes', errors, idx);
  }
  if (format === 'text') {
    return { lines: [], format: 'text', errors: ['Paste or upload the bill as CSV or LEDES so every line can be checked. Plain text cannot be checked.'] };
  }
  const rows = splitCsv(raw);
  if (rows.length < 2) return { lines: [], format: 'csv', errors: ['The file needs a header row and at least one line.'] };
  const idx = mapHeaders(rows[0]);
  const lines = rows.slice(1).map(r => ({ date: r[idx.date], timekeeper: r[idx.timekeeper], task: r[idx.task], hours: r[idx.hours], rate: r[idx.rate], amount: r[idx.amount], description: r[idx.description] }));
  return finish(lines, 'csv', errors, idx);
}

function finish(rawLines, format, errors, idx) {
  for (const f of ['date', 'description']) if (idx[f] === undefined) errors.push(`The file has no ${f} column.`);
  if (idx.hours === undefined && idx.amount === undefined) errors.push('The file needs an hours or amount column.');
  const lines = rawLines.map((l, i) => ({
    lineId: `L${i + 1}`,
    date: normDate(l.date),
    dateRaw: String(l.date || ''),
    timekeeper: String(l.timekeeper || '').trim(),
    task: String(l.task || '').trim(),
    hours: num(l.hours),
    rate: num(l.rate),
    amount: num(l.amount),
    description: String(l.description || '').replace(/\s+/g, ' ').trim(),
  }));
  return { lines, format, errors };
}

// ---------- Pre-check ----------
// Checks every firm can see and fix before sending. Carrier billing guidelines and
// the carrier's own rate rules are NOT used here, so nothing about the carrier's
// internal rules leaks to the firm.
const VAGUE = /^(review( the)? (file|matter|documents?|records?)|work on (the )?(case|matter|file)|attention to (the )?(file|matter)|misc(ellaneous)?|general|call|email|conference|meeting|research|file review|t\/c|tc)\.?$/i;

export function precheckBill(lines, ctx = {}) {
  const blocking = [], warnings = [];
  const maxHours = ctx.maxHoursPerDay || 10;
  const closed = ctx.closedOn ? String(ctx.closedOn).slice(0, 10) : null;
  const today = (ctx.today || new Date().toISOString()).slice(0, 10);
  if (!lines.length) blocking.push({ lineId: null, message: 'No line items were found.' });
  const seen = new Map();
  let totalHours = 0, totalAmount = 0;
  for (const l of lines) {
    if (!l.date) { blocking.push({ lineId: l.lineId, message: `Date "${l.dateRaw}" is not a real date (use YYYY-MM-DD).` }); continue; }
    if (l.hours == null && l.amount == null) { blocking.push({ lineId: l.lineId, message: 'Enter the hours or the amount for this line.' }); continue; }
    if (!l.description) { blocking.push({ lineId: l.lineId, message: 'Add a description for this line.' }); continue; }
    if (l.hours != null && (l.hours <= 0 || l.hours > 24)) { blocking.push({ lineId: l.lineId, message: `Hours (${l.hours}) must be more than 0 and no more than 24.` }); continue; }
    totalHours += l.hours || 0;
    totalAmount += l.amount != null ? l.amount : (l.hours || 0) * (l.rate || 0);
    if (l.description.length < 15 || VAGUE.test(l.description)) warnings.push({ lineId: l.lineId, message: 'The description is too short or general. Say what was done and why.' });
    if (closed && l.date > closed) warnings.push({ lineId: l.lineId, message: `Dated ${l.date}, after the matter closed on ${closed}.` });
    if (l.date > today) warnings.push({ lineId: l.lineId, message: `Dated ${l.date}, which is in the future.` });
    const key = `${l.timekeeper}|${l.date}|${l.description.toLowerCase()}`;
    if (seen.has(key)) warnings.push({ lineId: l.lineId, message: `Looks like a duplicate of ${seen.get(key)}.` });
    else seen.set(key, l.lineId);
  }
  const byDay = new Map();
  for (const l of lines) {
    if (!l.date || l.hours == null) continue;
    const k = `${l.timekeeper}|${l.date}`;
    byDay.set(k, (byDay.get(k) || 0) + l.hours);
  }
  for (const [k, h] of byDay) {
    if (h > maxHours) {
      const [tk, date] = k.split('|');
      warnings.push({ lineId: null, message: `${tk || 'Timekeeper'} has ${Math.round(h * 10) / 10} hours on ${date}. Check this day.` });
    }
  }
  const budget = ctx.budget;
  if (budget && budget.remaining != null && totalAmount > budget.remaining) {
    warnings.push({ lineId: null, message: `This bill ($${totalAmount.toFixed(2)}) is more than the remaining budget ($${budget.remaining.toFixed(2)}).` });
  }
  return {
    ok: blocking.length === 0,
    blocking, warnings,
    totals: { lines: lines.length, hours: Math.round(totalHours * 100) / 100, amount: Math.round(totalAmount * 100) / 100 },
  };
}

// ---------- Input cleaning for firm writes ----------
const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, n);

export function cleanAuthorityRequest(input) {
  const amt = num(input && input.amount);
  const reasoning = clip(input && input.reasoning, 2000);
  if (amt == null || amt <= 0 || amt > 50000000) return { error: 'Enter the amount you are asking for (more than 0, up to $50,000,000).' };
  if (reasoning.length < 20) return { error: 'Explain the request in at least a sentence or two.' };
  return { value: { amount: Math.round(amt * 100) / 100, reasoning } };
}

export const REPORT_KINDS = ['Status report', 'Evaluation', 'Settlement recommendation', 'Other'];
export function cleanReport(input) {
  const kind = REPORT_KINDS.includes(input && input.kind) ? input.kind : 'Status report';
  const title = clip(input && input.title, 120);
  const body = clip(input && input.body, 8000);
  if (!title) return { error: 'Give the report a title.' };
  if (body.length < 20) return { error: 'The report needs a few sentences of content.' };
  return { value: { kind, title, body } };
}

export function cleanTaskResponse(input) {
  const text = clip(input && input.response, 4000);
  if (text.length < 2) return { error: 'Write a response before sending.' };
  return { value: { response: text } };
}

// ---------- Matter activity since last visit ----------
export function whatsNew(c, sinceIso, documents = []) {
  const since = sinceIso ? String(sinceIso).slice(0, 10) : '0000-00-00';
  const updates = (c.updates || []).filter(u => u && String(u.date || '').slice(0, 10) > since).length;
  const docs = documents.filter(d => String(d.createdAt || '').slice(0, 10) > since).length;
  return { updates, documents: docs, total: updates + docs };
}

// ---------- Dates and tasks for the calendar ----------
const KEY_LABELS = { sol: 'Statute of limitations', trial: 'Trial', mediation: 'Mediation', deposition: 'Deposition', hearing: 'Hearing', discovery: 'Discovery cutoff', responseDue: 'Response due', answerDue: 'Answer due', nextHearing: 'Next hearing' };
export function calendarItems(c) {
  const items = [];
  const keys = c.keyDates || {};
  for (const [k, v] of Object.entries(keys)) {
    const d = normDate(v);
    if (d) items.push({ date: d, label: KEY_LABELS[k] || k.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase()), matter: c.matterNo, client: c.client, caseId: c.id });
  }
  if (c.deadline) {
    const d = normDate(c.deadline);
    if (d) items.push({ date: d, label: 'Matter deadline', matter: c.matterNo, client: c.client, caseId: c.id });
  }
  for (const t of c.tasks || []) {
    if (t && !t.done) {
      const d = normDate(t.due);
      if (d) items.push({ date: d, label: 'Task: ' + String(t.title || t.text || 'open item').slice(0, 80), matter: c.matterNo, client: c.client, caseId: c.id });
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

// Builds an iCalendar file of all-day events. Text is escaped per RFC 5545.
export function buildIcs(items, calName = 'Matter dates', now = new Date()) {
  const esc = s => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const fold = line => {
    const out = [];
    let s = line;
    while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74); }
    out.push(s);
    return out.join('\r\n');
  };
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Case Closed//Matter dates//EN', 'CALSCALE:GREGORIAN', fold('X-WR-CALNAME:' + esc(calName))];
  items.forEach((it, i) => {
    const day = it.date.replace(/-/g, '');
    const next = new Date(it.date + 'T00:00:00Z'); next.setUTCDate(next.getUTCDate() + 1);
    const end = next.toISOString().slice(0, 10).replace(/-/g, '');
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${day}-${i}-${Math.abs(hash(it.matter + it.label)).toString(36)}@caseclosed`);
    lines.push('DTSTAMP:' + stamp);
    lines.push('DTSTART;VALUE=DATE:' + day);
    lines.push('DTEND;VALUE=DATE:' + end);
    lines.push(fold('SUMMARY:' + esc(`${it.label} — ${it.matter || ''}`)));
    if (it.client) lines.push(fold('DESCRIPTION:' + esc(it.client)));
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

function hash(s) { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) | 0; return h; }
