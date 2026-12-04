// ---------------------------------------------------------------
// OPERATIONS HELPERS. Plain functions with no database or network access,
// so each rule can be tested with sample data. server.js calls these from
// its routes; the app screens use the same rules for display.
//   handoffSummary      - a written summary saved when a file changes hands
//   statusLetter        - a draft status update for a carrier or client
//   settlementsOverLimit- settlements above a user's authority
//   matchEmailToCases   - suggests which matter an inbound email belongs to
//   auditCsv            - the audit log as a spreadsheet file
// ---------------------------------------------------------------

const money = n => '$' + Math.round(Number(n) || 0).toLocaleString('en-US');
const cleanText = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();

// Open tasks, sorted by due date. Tasks can be { text, due, done }.
function openTasks(caseObj) {
  return (caseObj.tasks || []).filter(t => t && !t.done)
    .sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')));
}

// A plain-language summary for the person taking over a file.
function handoffSummary(caseObj, { fromName, toName, date }) {
  const tasks = openTasks(caseObj).slice(0, 8);
  const updates = (caseObj.updates || []).slice(-3).reverse();
  const lines = [];
  lines.push(`Handoff${fromName ? ' from ' + fromName : ''}${toName ? ' to ' + toName : ''} on ${date}`);
  lines.push(`Matter ${caseObj.matterNo || caseObj.id}: ${cleanText(caseObj.client)}${caseObj.type ? ' (' + caseObj.type + ')' : ''}`);
  lines.push(`Status: ${caseObj.status || 'Open'}${caseObj.litigationStage ? ', stage: ' + caseObj.litigationStage : ''}`);
  if (caseObj.deadline) lines.push(`Next key deadline: ${caseObj.deadline}`);
  if (caseObj.insurance && (caseObj.insurance.reserveAmount || caseObj.insurance.carrier)) {
    lines.push(`Reserve: ${money(caseObj.insurance.reserveAmount)}${caseObj.insurance.carrier ? ', carrier: ' + caseObj.insurance.carrier : ''}`);
  }
  lines.push('');
  lines.push(tasks.length ? 'Open tasks:' : 'Open tasks: none recorded.');
  tasks.forEach(t => lines.push(`- ${cleanText(t.text)}${t.due ? ' (due ' + t.due + ')' : ''}`));
  if (updates.length) {
    lines.push('');
    lines.push('Latest updates:');
    updates.forEach(u => lines.push(`- ${u.date || ''} ${u.type ? '[' + u.type + '] ' : ''}${cleanText(u.text).slice(0, 220)}`));
  }
  return lines.join('\n');
}

// Draft status letter. It is a draft for a person to review, not a sent message.
function statusLetter(caseObj, { orgName, date }) {
  const ref = caseObj.matterNo || caseObj.id;
  const claimNo = caseObj.insurance?.claimNo ? ` (claim ${caseObj.insurance.claimNo})` : '';
  const tasks = openTasks(caseObj).slice(0, 5);
  const updates = (caseObj.updates || []).slice(-3).reverse();
  const out = [];
  out.push(`Subject: Status update, matter ${ref}${claimNo}`);
  out.push('');
  out.push(`Date: ${date}`);
  out.push('');
  out.push('Hello,');
  out.push('');
  out.push(`This is a status update on matter ${ref}${claimNo}, for ${cleanText(caseObj.client) || 'your file'}.`);
  out.push('');
  out.push(`Current status: ${caseObj.status || 'Open'}${caseObj.litigationStage ? ' (' + caseObj.litigationStage + ')' : ''}.`);
  if (caseObj.deadline) out.push(`Next key date: ${caseObj.deadline}.`);
  if (caseObj.insurance?.reserveAmount) out.push(`Current reserve: ${money(caseObj.insurance.reserveAmount)}.`);
  if (updates.length) {
    out.push('');
    out.push('Recent activity:');
    updates.forEach(u => out.push(`- ${u.date || ''}: ${cleanText(u.text).slice(0, 220)}`));
  }
  if (tasks.length) {
    out.push('');
    out.push('Next steps:');
    tasks.forEach(t => out.push(`- ${cleanText(t.text)}${t.due ? ' (by ' + t.due + ')' : ''}`));
  }
  out.push('');
  out.push('Please reply if you need anything else.');
  out.push('');
  out.push(orgName || '');
  return out.join('\n');
}

// Settlements over a user's limit. Admins and owners pass in limit = Infinity.
function settlementsOverLimit(settlements, limit) {
  const max = Number(limit);
  if (!Number.isFinite(max)) return [];
  return (settlements || []).filter(s => s && Number(s.amount || 0) > max);
}

// Suggests matters for an inbound email. Looks for matter numbers and claim
// numbers in the subject and body. Returns the best matches first, never
// attaches anything by itself.
function matchEmailToCases(subject, body, cases) {
  const text = (String(subject || '') + '\n' + String(body || '')).toUpperCase();
  const scored = [];
  for (const c of cases || []) {
    let score = 0;
    const reasons = [];
    const m = String(c.matterNo || '').trim();
    const cn = String(c.insurance?.claimNo || '').trim();
    if (m && text.includes(m.toUpperCase())) { score += 3; reasons.push('matter number'); }
    if (cn && text.includes(cn.toUpperCase())) { score += 3; reasons.push('claim number'); }
    if (score > 0) scored.push({ caseId: c.id, matterNo: c.matterNo, client: c.client, score, reasons });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, 5);
}

// The audit log as a spreadsheet file. Quotes every cell so commas and
// line breaks inside text can't break the columns.
function auditCsv(rows) {
  const header = ['When', 'Who', 'Action', 'Type', 'Record', 'Details', 'IP'];
  const cell = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const lines = [header.map(cell).join(',')];
  for (const r of rows || []) {
    lines.push([r.created_at ? new Date(r.created_at).toISOString() : '', r.user_email || r.user_name || '', r.action, r.entity_type, r.entity_id,
      r.detail ? JSON.stringify(r.detail) : '', r.ip_address].map(cell).join(','));
  }
  return lines.join('\n');
}

export { handoffSummary, statusLetter, settlementsOverLimit, matchEmailToCases, auditCsv, openTasks };
