/** Shared Sunday → Saturday week helpers. All keys are 'YYYY-MM-DD' calendar dates. */
const pad2 = (n) => String(n).padStart(2, '0');
const localKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** Calendar date a stored Date belongs to (records are stored at local or UTC midnight). */
function dateKey(date) {
  const d = new Date(date);
  const isLocalMidnight = d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0;
  return isLocalMidnight ? localKey(d) : d.toISOString().slice(0, 10);
}

function parseKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Sunday key of the week containing the given 'YYYY-MM-DD' key. */
function weekStartKey(key) {
  const d = parseKey(key);
  return localKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay()));
}

function addDaysKey(key, n) {
  const d = parseKey(key);
  return localKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

/** Week containing `input` (a 'YYYY-MM-DD' string, Date, or empty = today). */
function weekRange(input) {
  const key = typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input) ? input : localKey(input ? new Date(input) : new Date());
  const startKey = weekStartKey(key);
  const days = Array.from({ length: 7 }, (_, i) => addDaysKey(startKey, i));
  const start = parseKey(startKey);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7); // exclusive
  // Widen by a day each side: records may be stored at UTC midnight. Callers re-bucket via dateKey().
  const queryStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1);
  const queryEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 8);
  return { startKey, endKey: days[6], days, start, end, queryStart, queryEnd };
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

module.exports = { pad2, localKey, dateKey, parseKey, weekStartKey, addDaysKey, weekRange, round2 };
