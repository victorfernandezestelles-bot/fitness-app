import { BASICS, BASICS_BY_ID, mult, scale, sumNut } from './nutrients.js';
import { EXERCISES, EXERCISES_BY_ID, GRIP_FACTOR, MUSCLES, MUSCLE_NAME, defaultCfg, e1rm } from './exercises.js';
import { $, addDays, fmt, isDate, localDay, norm, parseISO, today } from './util.js';
import { S } from './state.js';

/* ---------- datos derivados ---------- */

export const getFood = (id) => S.foods[id] || BASICS_BY_ID[id] || null;
export function allFoods() {
  const own = Object.values(S.foods);
  const ownIds = new Set(own.map((f) => f.id));
  return [...own, ...BASICS.filter((b) => !ownIds.has(b.id))];
}
export const dayOf = (date) => S.days[date] || { entries: [], steps: null };

export function isTrainDay(date) {
  const d = S.days[date];
  if (d?.type) return d.type === 'train';
  return Object.values(S.workouts).some((w) => w.date === date);
}
export const hasTrainGoals = () => Object.values(S.settings.goalsTrain || {}).some((v) => v != null);
export function goalsFor(date) {
  const g = S.settings.goals;
  if (!hasTrainGoals() || !isTrainDay(date)) return g;
  const t = S.settings.goalsTrain;
  return { kcal: t.kcal ?? g.kcal, p: t.p ?? g.p, c: t.c ?? g.c, f: t.f ?? g.f, steps: g.steps };
}
export function ensureDay(date) {
  if (!S.days[date]) S.days[date] = { entries: [], steps: null };
  return S.days[date];
}

export function recipeTotals(r) {
  const parts = [];
  let missing = 0;
  let weight = 0;
  for (const it of r.items) {
    const f = getFood(it.foodId);
    if (!f) { missing++; continue; }
    parts.push(scale(f.per100, it.g || 0));
    weight += it.g || 0;
  }
  const { tot } = sumNut(parts);
  return { total: tot, missing, rawWeight: weight };
}

// Nutrientes de un elemento (alimento o receta) para una cantidad y unidad
/* ---------- unidades («2 huevos») ----------
   Una entrada por unidades guarda unit = 'u:<gramos de una>:<nombre>', así sigue siendo
   correcta aunque luego cambie el peso de la unidad del alimento. */
export const unitCode = (g, n) => `u:${g}:${n}`;
export function parseUnit(unit) {
  if (typeof unit !== 'string' || !unit.startsWith('u:')) return null;
  const i = unit.indexOf(':', 2);
  const g = Number(unit.slice(2, i));
  return g > 0 ? { g, n: unit.slice(i + 1) || 'unidad' } : null;
}
export const pluralEs = (w, n) => (n === 1 || !w ? w : /[aeiouáéó]$/i.test(w) ? w + 's' : /z$/i.test(w) ? w.slice(0, -1) + 'ces' : w + 'es');
export const gramsOf = (qty, unit) => { const u = parseUnit(unit); return u ? qty * u.g : qty; };

export function nutFor(item, qty, unit) {
  if (item.type === 'food') {
    const f = getFood(item.id);
    return f ? scale(f.per100, gramsOf(qty, unit)) : null;
  }
  const r = S.recipes[item.id];
  if (!r) return null;
  const { total } = recipeTotals(r);
  if (unit === 'g') return r.cookedG ? mult(total, qty / r.cookedG) : null;
  return mult(total, qty / (r.servings || 1));
}

export function itemName(item) {
  if (item.type === 'food') return getFood(item.id)?.name || 'Alimento borrado';
  return S.recipes[item.id]?.name || 'Receta borrada';
}

export function qtyLabel(qty, unit) {
  if (unit === 'ud') return 'a mano';
  if (unit === 'rac') return `${fmt(qty, 2)} ${qty === 1 ? 'ración' : 'raciones'}`;
  const u = parseUnit(unit);
  if (u) return `${fmt(qty, 2)} ${pluralEs(u.n, qty)} (${fmt(qty * u.g, 0)} g)`;
  return `${fmt(qty, 0)} g`;
}

/* ---------- favoritos ---------- */
export const favKey = (type, id) => `${type}:${id}`;
export const isFav = (type, id) => !!S.settings.favs?.[favKey(type, id)];
export function favItems() {
  const rec = recentItems(60);
  return Object.keys(S.settings.favs || {}).map((k) => {
    const i = k.indexOf(':');
    const type = k.slice(0, i), id = k.slice(i + 1);
    if (type === 'food' ? !getFood(id) : !S.recipes[id]) return null;
    const last = rec.find((r) => r.type === type && r.id === id);
    return { type, id, qty: last?.qty ?? null, unit: last?.unit ?? null };
  }).filter(Boolean).sort((a, b) => itemName(a).localeCompare(itemName(b), 'es'));
}

// Cantidad por defecto al apuntar algo (la misma que propone la hoja de cantidad)
export function defaultUnit(it) {
  if (it.type !== 'food') return 'rac';
  const f = getFood(it.id);
  return f?.unitG ? unitCode(f.unitG, f.unitName || 'unidad') : 'g';
}
export function defaultQty(it) {
  if (it.type !== 'food') return 1;
  const f = getFood(it.id);
  return f?.unitG ? 1 : f?.servingG || 100;
}

/* ---------- calendario de cumplimiento ---------- */
export const dayKcal = (date) => dayOf(date).entries.reduce((a, e) => a + (Number(e.n?.kcal) || 0), 0);
// Día entrenado de verdad: un entrenamiento de fuerza con algo apuntado o una actividad
export function trainedOn(date) {
  if (Object.values(S.workouts).some((w) => w.date === date && w.exercises.length)) return true;
  return Object.values(S.activities || {}).some((a) => a.date === date);
}
export function dayMarks(date) {
  const day = dayOf(date);
  const g = goalsFor(date);
  const kcal = dayKcal(date);
  return {
    kcal: !!(g.kcal && day.entries.length && Math.abs(kcal - g.kcal) <= g.kcal * 0.1),
    steps: !!(g.steps && day.steps != null && day.steps >= g.steps),
    train: trainedOn(date),
  };
}

// La comida que toca según la hora
export function guessMeal(d = new Date()) {
  const h = d.getHours() + d.getMinutes() / 60;
  if (h >= 5 && h < 11) return 'desayuno';
  if (h >= 11 && h < 16.5) return 'comida';
  if (h >= 16.5 && h < 20) return 'merienda';
  if (h >= 20 && h < 23.5) return 'cena';
  return 'otros';
}

export function recentItems(limit = 12) {
  const out = [];
  const seen = new Set();
  const dates = Object.keys(S.days).sort().reverse().slice(0, 45);
  for (const d of dates) {
    const entries = [...S.days[d].entries].reverse();
    for (const e of entries) {
      const key = e.type === 'quick' ? 'quick:' + norm(e.name) : e.type + ':' + e.ref;
      if (seen.has(key)) continue;
      if (e.type === 'quick') {
        seen.add(key);
        out.push({ type: 'quick', name: e.name, n: e.n });
        if (out.length >= limit) return out;
        continue;
      }
      if (e.type === 'food' ? !getFood(e.ref) : !S.recipes[e.ref]) continue;
      seen.add(key);
      out.push({ type: e.type, id: e.ref, qty: e.qty, unit: e.unit });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export function needsBackup() {
  const hasData = Object.keys(S.days).length > 0 || Object.keys(S.weights).length > 0 || Object.keys(S.workouts).length > 0;
  if (!hasData) return false;
  const last = S.settings.lastBackup;
  if (!last) {
    const first = Object.keys(S.days).concat(Object.keys(S.weights)).sort()[0];
    return first && first <= addDays(today(), -7);
  }
  return localDay(last) <= addDays(today(), -8);
}

/* ---------- vista: Progreso ---------- */

export function weightSeries(days) {
  const from = addDays(today(), -days + 1);
  const dates = Object.keys(S.weights).filter((d) => d >= addDays(from, -6)).sort();
  const pts = [];
  for (const d of dates) {
    if (d < from) continue;
    // Media de los registros de los 7 días que terminan en esta fecha
    const from7 = addDays(d, -7);
    const win = dates.filter((x) => x <= d && x > from7);
    const avg = win.reduce((a, x) => a + S.weights[x], 0) / win.length;
    pts.push({ d, w: S.weights[d], avg });
  }
  return pts;
}

/* ---------- entrenamiento ---------- */

export const getEx = (id) => S.exercises[id] || EXERCISES_BY_ID[id] || null;
export function allExercises() {
  const own = Object.values(S.exercises);
  const ownIds = new Set(own.map((e) => e.id));
  return [...own, ...EXERCISES.filter((e) => !ownIds.has(e.id))].sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
export const exName = (we) => getEx(we.exId)?.name || we.name || 'Ejercicio borrado';
export const mondayOf = (s) => { const d = parseISO(s); return addDays(s, -((d.getDay() + 6) % 7)); };
export const emptySet = () => ({ kg: null, reps: null, t: 'n', done: false });
export const isEffective = (st) => st.t !== 'w' && (st.done || (st.reps || 0) > 0);
// Bajadas de un dropset ('d') y bloques de un rest-pause ('rp'): van debajo de su serie y no son series nuevas
export const isSeg = (st) => st.t === 'd' || st.t === 'rp';
// Series efectivas «de verdad» (sin calentamiento ni bajadas o bloques): las que cuentan para el 1RM, la progresión y «la última vez»
export const isMainSet = (st) => isEffective(st) && !isSeg(st);
export const SEG_LABEL = { d: 'DS', rp: 'RP' };

// Valor de las series de un ejercicio para el recuento por músculo: 1 por serie,
// +0,5 por cada bajada de dropset y, en rest-pause, +0,5 el 2.º bloque y +0,25 cada uno de los siguientes
export function setLoad(sets) {
  let load = 0;
  let rp = 0;
  for (const st of sets || []) {
    if (st.t === 'w') continue;
    if (!isSeg(st)) { rp = 0; if (isEffective(st)) load += 1; continue; }
    if (!isEffective(st)) continue;
    if (st.t === 'd') load += 0.5;
    else { rp++; load += rp === 1 ? 0.5 : 0.25; }
  }
  return load;
}

// Ejercicios de espalda: el principal es dorsal, espalda alta o trapecio (0.32.0: suman agarre por defecto)
const BACK_PRIMARY_SET = new Set(['dorsal', 'espalda-alta', 'trapecio']);
export const isBackEx = (ex) => !!ex && (ex.primary || []).some((m) => BACK_PRIMARY_SET.has(m));
// Agarre si nunca se ha tocado «Trabaja el agarre»: la ficha de la app o, en cualquier ejercicio de espalda, el antebrazo
export function defaultGrip(exId, ex) {
  const cat = EXERCISES_BY_ID[exId]?.grip;
  if (cat && cat.length) return cat;
  return isBackEx(ex) ? ['antebrazo'] : [];
}
// Músculos que trabajan el agarre en este ejercicio: lo que diga el ejercicio guardado («Trabaja el agarre»
// al editarlo) o, si nunca se ha tocado, lo de defaultGrip. Con straps (we.straps) ese día no hay agarre.
export function gripOf(exId, ex, we) {
  if (we?.straps) return [];
  const own = S.exercises[exId];
  const g = Array.isArray(own?.grip) ? own.grip : defaultGrip(exId, ex || getEx(exId));
  return ex ? g.filter((m) => !ex.primary.includes(m) && !ex.secondary.includes(m)) : g;
}
// «Cuenta en el volumen» (0.32.0): media serie en ejercicios que prolongan otra serie (p. ej. Kelso tras remo).
// Solo afecta a las series por músculo; el tonelaje sigue completo.
export const volFactor = (ex) => (Number(ex?.vol) === 0.5 ? 0.5 : 1);
// ¿Tiene sentido la casilla «Straps» en este ejercicio? (solo si suma agarre)
export const hasGrip = (exId) => { const ex = getEx(exId); return !!ex && gripOf(exId, ex).length > 0; };
// Straps de la última vez que se hizo el ejercicio (para que la casilla salga igual)
export function lastStraps(exId) {
  for (const w of workoutsSorted()) {
    const we = w.exercises.find((x) => x.exId === exId);
    if (we) return !!we.straps;
  }
  return false;
}

// Suma al recuento por músculo las series de un ejercicio
const KNOWN_MUSCLE = new Set(MUSCLES.map((m) => m.k));
function addLoad(vol, ex, exId, load, byMuscle, name, we) {
  load *= volFactor(ex);
  const add = (m, v) => {
    if (!KNOWN_MUSCLE.has(m)) return; // músculo que esta versión no conoce: no cuenta
    vol[m] = (vol[m] || 0) + v;
    if (byMuscle) byMuscle[m][name] = (byMuscle[m][name] || 0) + v;
  };
  for (const m of ex.primary) add(m, load);
  for (const m of ex.secondary) add(m, load / 2);
  for (const m of gripOf(exId, ex, we)) add(m, load * GRIP_FACTOR);
}

// Texto de unas series con sus bajadas y bloques: «25×7 (DS 20×6, 15×5)» o «60×10 (RP +4 +3)»
export function setsText(sets) {
  const out = [];
  for (const st of sets || []) {
    const last = out[out.length - 1];
    if (!isSeg(st) || !last) { out.push({ st, text: setText(st), groups: [] }); continue; }
    let g = last.groups[last.groups.length - 1];
    if (!g || g.t !== st.t) { g = { t: st.t, items: [] }; last.groups.push(g); }
    g.items.push(st.t === 'rp' && (st.kg == null || st.kg === last.st.kg) ? `+${st.reps == null ? '–' : fmt(st.reps)}` : st.t === 'rp' ? `+${setText(st)}` : setText(st));
  }
  return out.map((p) => p.text + p.groups.map((g) => ` (${SEG_LABEL[g.t]} ${g.items.join(g.t === 'rp' ? ' ' : ', ')})`).join('')).join(' · ');
}
export const workoutsSorted = () => Object.values(S.workouts).sort((a, b) => (b.date + (b.start || '')).localeCompare(a.date + (a.start || '')));
export const setText = (st) => `${st.kg == null ? '–' : fmt(st.kg, 2)}×${st.reps == null ? '–' : fmt(st.reps)}`;
export const musclesText = (ex, we) => {
  if (!ex) return '';
  const p = ex.primary.map((m) => MUSCLE_NAME[m]).join(', ');
  const s = ex.secondary.map((m) => MUSCLE_NAME[m]).join(', ');
  const g = gripOf(ex.id, ex, we).map((m) => MUSCLE_NAME[m]).join(', ');
  return p + (s ? ` · también ${s.toLowerCase()}` : '') + (g ? ` · agarre: ${g.toLowerCase()}` : '') + (volFactor(ex) < 1 ? ' · cuenta media serie' : '');
};

// Kg movidos en unas series: kilos × repeticiones de las series efectivas (sin calentamiento)
export function setTonnage(sets) {
  let t = 0;
  for (const st of sets || []) if (isEffective(st)) t += (Number(st.kg) || 0) * (Number(st.reps) || 0);
  return t;
}

export function workoutStats(w) {
  let sets = 0;
  let tonnage = 0;
  for (const we of w.exercises) {
    sets += we.sets.filter((st) => isEffective(st) && !isSeg(st)).length;
    tonnage += setTonnage(we.sets);
  }
  return { sets, tonnage };
}

// Tonelaje directo: los kg del ejercicio cuentan solo para sus músculos principales.
// Indirecto (aparte): los kg de los ejercicios donde el músculo es secundario o de agarre.
// En pantalla solo se suma al directo si se activa «Añadir tonelaje indirecto».
function addTonnage(ton, tonInd, ex, exId, kg, we) {
  if (!kg) return;
  for (const m of ex.primary) if (KNOWN_MUSCLE.has(m)) ton[m] = (ton[m] || 0) + kg;
  if (tonInd) for (const m of [...ex.secondary, ...gripOf(exId, ex, we)]) if (KNOWN_MUSCLE.has(m)) tonInd[m] = (tonInd[m] || 0) + kg;
}

export const weekVolume = (monday) => periodVolume(monday, addDays(monday, 6));

// Series por músculo entre dos fechas (ambas incluidas)
export function periodVolume(from, end) {
  const vol = Object.fromEntries(MUSCLES.map((m) => [m.k, 0]));
  const ton = Object.fromEntries(MUSCLES.map((m) => [m.k, 0]));
  const tonInd = Object.fromEntries(MUSCLES.map((m) => [m.k, 0]));
  const byMuscle = Object.fromEntries(MUSCLES.map((m) => [m.k, {}]));
  let sessions = 0;
  let sets = 0;
  for (const w of Object.values(S.workouts)) {
    if (w.date < from || w.date > end) continue;
    sessions++;
    for (const we of w.exercises) {
      const ex = getEx(we.exId);
      const n = setLoad(we.sets);
      if (!ex || !n) continue;
      sets += we.sets.filter(isMainSet).length;
      addLoad(vol, ex, we.exId, n, byMuscle, exName(we), we);
      addTonnage(ton, tonInd, ex, we.exId, setTonnage(we.sets), we);
    }
  }
  return { vol, ton, tonInd, byMuscle, sessions, sets };
}

/* ---------- gimnasios ----------
   Cada entreno puede llevar el gimnasio donde se hizo (w.gym = id, w.gymName = su nombre en ese momento).
   Las máquinas y poleas pesan distinto en cada gimnasio: «la última vez», la progresión, el historial y las
   gráficas de cada ejercicio van por gimnasio. Las series por músculo, el tonelaje y los totales, no. */
export const gymOf = (w) => (w && typeof w.gym === 'string' ? w.gym : '');
export const gymList = () => (Array.isArray(S.settings.gyms) ? S.settings.gyms.filter((g) => g && g.id && g.name) : []);
// Nombre de un gimnasio: el de la lista; si ya no está, el que guardó su último entreno
export function gymName(id) {
  if (!id) return 'Sin gimnasio';
  const g = gymList().find((x) => x.id === id);
  if (g) return g.name;
  const w = workoutsSorted().find((x) => gymOf(x) === id && x.gymName);
  return w ? w.gymName : 'Gimnasio';
}
// Gimnasios con entrenos (de un ejercicio, si se da), del usado más recientemente al más antiguo
export function gymsUsed(exId) {
  const seen = new Map();
  for (const w of workoutsSorted()) {
    if (exId && !w.exercises.some((we) => we.exId === exId && we.sets.some(isMainSet))) continue;
    const id = gymOf(w);
    if (!seen.has(id)) seen.set(id, { id, name: gymName(id) });
  }
  return [...seen.values()];
}
// Nota fija de un ejercicio en un gimnasio. Las antiguas (de antes de la 0.27) valen en todos los gimnasios.
export function fixedNote(exId, gym) {
  const byGym = S.settings.gymNotes?.[gym || '']?.[exId];
  return byGym || S.settings.exNotes?.[exId] || '';
}

// Gimnasio para un entreno nuevo: el del último entreno, si sigue en la lista; si no, el primero de la lista
// Gimnasios de un ejercicio (máquinas que solo hay allí). Vacío = sale en todos.
// Si se quita un gimnasio de la lista, el ejercicio vuelve a salir en todos.
export function exGyms(ex) {
  const ids = Array.isArray(ex?.gyms) ? ex.gyms : [];
  const list = gymList();
  return ids.filter((id) => list.some((g) => g.id === id));
}
// ¿Sale este ejercicio al añadir en un entreno de ese gimnasio? (sin gimnasio elegido salen todos)
export const exInGym = (ex, gym) => { const gs = exGyms(ex); return !gym || !gs.length || gs.includes(gym); };

export function currentGym() {
  const list = gymList();
  if (!list.length) return '';
  const last = workoutsSorted().find((w) => list.some((g) => g.id === gymOf(w)));
  return last ? gymOf(last) : list[0].id;
}

// Series de la sesión anterior en la que apareció el ejercicio (en el mismo gimnasio que el entreno actual)
export function lastPerformance(exId, current) {
  for (const w of workoutsSorted()) {
    if (current && (w.id === current.id || w.date > current.date)) continue;
    if (current && gymOf(w) !== gymOf(current)) continue;
    const we = w.exercises.find((x) => x.exId === exId);
    if (!we) continue;
    const sets = we.sets.filter(isMainSet);
    if (sets.length) return { date: w.date, sets, all: we.sets.filter(isEffective) };
  }
  return null;
}

// Sesiones de un ejercicio, de la más reciente a la más antigua. Con gym, solo las de ese gimnasio.
export function exerciseHistory(exId, gym) {
  const out = [];
  for (const w of workoutsSorted()) {
    if (gym !== undefined && gymOf(w) !== gym) continue;
    for (const we of w.exercises) {
      if (we.exId !== exId) continue;
      const sets = we.sets.filter(isMainSet);
      if (!sets.length) continue;
      let best = null;
      for (const st of sets) {
        const v = e1rm(st.kg, st.reps);
        if (v != null && (best == null || v > best)) best = v;
      }
      out.push({ date: w.date, wid: w.id, gym: gymOf(w), sets, all: we.sets.filter(isEffective), best });
    }
  }
  return out;
}

export function workoutDuration(w) {
  if (!w.start || !w.end) return null;
  const ms = Date.parse(w.end) - Date.parse(w.start);
  return ms > 0 && ms < 6 * 3600e3 ? ms : null;
}

export function nextInRotation() {
  const grouped = Object.values(S.routines).filter((r) => r.group);
  if (!grouped.length) return null;
  let group = grouped[0].group;
  let lastSeq = -1;
  for (const w of workoutsSorted()) {
    const r = w.routineId && S.routines[w.routineId];
    if (r && r.group) { group = r.group; lastSeq = r.seq; break; }
  }
  const inGroup = grouped.filter((r) => r.group === group).sort((a, b) => a.seq - b.seq);
  return inGroup.find((r) => r.seq > lastSeq) || inGroup[0];
}

/* Progresión: rango de repeticiones e incremento por ejercicio */
export function exCfg(exId) {
  return { ...defaultCfg(getEx(exId)), ...(S.settings.exCfg?.[exId] || {}) };
}

// Doble progresión: se sube el peso cuando todas las series llegan al tope del rango
export function suggestion(last, cfg) {
  if (!last || !last.sets.length) return null;
  const work = last.sets;
  const topKg = Math.max(...work.map((x) => x.kg || 0));
  const allTop = work.every((x) => (x.reps || 0) >= cfg.max);
  if (allTop && topKg > 0) {
    return { type: 'up', kg: topKg + cfg.inc, text: `Sube a ${fmt(topKg + cfg.inc, 2)} kg: la última vez hiciste ${cfg.max} o más repeticiones en todas las series. Empieza buscando ${cfg.min}.` };
  }
  if (work.every((x) => (x.reps || 0) < cfg.min)) {
    return { type: 'down', text: `La última vez no llegaste a ${cfg.min} repeticiones. Si hoy tampoco llegas, baja un poco el peso.` };
  }
  return { type: 'reps', text: topKg > 0
    ? `Mantén ${fmt(topKg, 2)} kg y busca sumar repeticiones. Subirás cuando hagas ${cfg.max} en todas las series.`
    : `Busca sumar repeticiones hasta ${cfg.max} en todas las series.` };
}

/* ---------- medidas, medias semanales y gasto calórico ---------- */

export const MEASURES = [
  { k: 'cintura', l: 'Cintura', u: 'cm', hint: 'A la altura del ombligo, de pie, relajado y sin apretar la cinta.' },
  { k: 'hombros', l: 'Hombros', u: 'cm', hint: 'Contorno por la parte más ancha de los hombros, con los brazos relajados.' },
  { k: 'pecho', l: 'Pecho', u: 'cm', hint: 'A la altura de los pezones, después de soltar el aire.' },
  { k: 'brazo', l: 'Brazo', u: 'cm', hint: 'Bíceps contraído, por la parte más ancha. Mide siempre el mismo brazo.' },
  { k: 'cuello', l: 'Cuello', u: 'cm', hint: 'Justo por debajo de la nuez. Se usa para estimar el % de grasa.' },
  { k: 'cadera', l: 'Cadera', u: 'cm', hint: 'Por la parte más ancha de los glúteos.' },
  { k: 'muslo', l: 'Muslo', u: 'cm', hint: 'Por la parte más ancha, de pie y relajado.' },
  { k: 'gemelo', l: 'Gemelo', u: 'cm', hint: 'Por la parte más ancha.' },
  { k: 'grasa', l: '% de grasa medido', u: '%', hint: 'Solo si te lo mide una báscula de bioimpedancia o un profesional.' },
];
export const MEASURE_BY_K = Object.fromEntries(MEASURES.map((m) => [m.k, m]));

export const ACTIVITY = [
  [1.2, 'Sedentario: oficina y menos de 5.000 pasos'],
  [1.375, 'Ligero: 5.000–8.000 pasos o 1–3 entrenos por semana'],
  [1.55, 'Moderado: 8.000–12.000 pasos o 3–5 entrenos por semana'],
  [1.725, 'Alto: más de 12.000 pasos y entreno casi a diario'],
  [1.9, 'Muy alto: trabajo físico y entreno a diario'],
];

export const KCAL_PER_KG = 7700; // energía aproximada de 1 kg de peso corporal

export function measureSeries(k) {
  return Object.keys(S.measures).sort().filter((d) => S.measures[d][k] != null).map((d) => ({ d, v: S.measures[d][k] }));
}
export function latestMeasure(k) {
  const s = measureSeries(k);
  return s.length ? s[s.length - 1] : null;
}

// % de grasa estimado con la fórmula de la Marina de EE. UU. (medidas en cm)
export function navyBodyFat() {
  const p = S.settings.profile;
  const h = p.height;
  const waist = latestMeasure('cintura')?.v;
  const neck = latestMeasure('cuello')?.v;
  if (!h || !waist || !neck || !p.sex) return null;
  if (p.sex === 'h') {
    if (waist <= neck) return null;
    return 495 / (1.0324 - 0.19077 * Math.log10(waist - neck) + 0.15456 * Math.log10(h)) - 450;
  }
  const hip = latestMeasure('cadera')?.v;
  if (!hip) return null;
  return 495 / (1.29579 - 0.35004 * Math.log10(waist + hip - neck) + 0.221 * Math.log10(h)) - 450;
}

export function latestWeight() {
  const ds = Object.keys(S.weights).sort();
  return ds.length ? S.weights[ds[ds.length - 1]] : null;
}

// Metabolismo basal (Mifflin-St Jeor) y gasto con el factor de actividad
export function formulaEnergy() {
  const p = S.settings.profile;
  const w = latestWeight();
  if (!p.sex || !p.birthYear || !p.height || !w) return null;
  const age = new Date().getFullYear() - p.birthYear;
  const bmr = 10 * w + 6.25 * p.height - 5 * age + (p.sex === 'h' ? 5 : -161);
  return { bmr, tdee: bmr * (p.activity || 1.55) };
}

// Gasto real: lo que comes de media menos lo que explica el cambio de peso (últimas 4 semanas)
export function dataEnergy() {
  const end = addDays(today(), -1);
  const start = addDays(end, -27);
  const intake = [];
  let estDays = 0;
  for (let i = 0; i < 28; i++) {
    const day = S.days[addDays(start, i)];
    if (!day || !day.entries.length) continue;
    const k = day.entries.reduce((a, e) => a + (Number(e.n?.kcal) || 0), 0);
    if (k >= 800) { intake.push(k); if (day.est) estDays++; } // días con menos se consideran a medio apuntar
  }
  const t0 = parseISO(start).getTime();
  const pts = Object.keys(S.weights).filter((d) => d >= start && d <= end).sort()
    .map((d) => ({ x: Math.round((parseISO(d).getTime() - t0) / 864e5), y: S.weights[d] }));
  const span = pts.length ? pts[pts.length - 1].x - pts[0].x : 0;
  const base = { intakeDays: intake.length, estDays, weightDays: pts.length, span };
  if (intake.length < 14 || pts.length < 8 || span < 14) return { ready: false, ...base };
  const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
  const my = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  const slope = pts.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / pts.reduce((a, p) => a + (p.x - mx) ** 2, 0);
  const kcalAvg = intake.reduce((a, b) => a + b, 0) / intake.length;
  return { ready: true, ...base, kcalAvg, weekly: slope * 7, tdee: kcalAvg - slope * KCAL_PER_KG };
}

export function weeklyWeights(n = 8) {
  const out = [];
  let mon = mondayOf(today());
  for (let i = 0; i < n; i++) {
    const w = weekWeight(mon);
    out.push({ mon, avg: w.avg, count: w.n });
    mon = addDays(mon, -7);
  }
  return out; // de la más reciente a la más antigua
}

// Objetivos: clave, nombre y unidad (propuestas del entrenador y su vista en el cliente)
export const GOAL_FIELDS = [['kcal', 'Calorías', 'kcal'], ['p', 'Proteínas', 'g'], ['c', 'Hidratos', 'g'], ['f', 'Grasas', 'g'], ['steps', 'Pasos', '']];

/* ---------- informe semanal ---------- */
const avgOf = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
function weekWeight(monday) {
  const v = [];
  for (let k = 0; k < 7; k++) { const x = S.weights[addDays(monday, k)]; if (x != null) v.push(x); }
  return { avg: avgOf(v), n: v.length };
}

// Resumen de lunes a domingo: peso, comida, pasos, sueño, entrenos, series y medidas
export function weekReport(monday) {
  const dates = Array.from({ length: 7 }, (_, k) => addDays(monday, k));
  const end = dates[6];
  const w = weekWeight(monday);
  const wPrev = weekWeight(addDays(monday, -7));
  const logged = dates.filter((d) => dayOf(d).entries.length);
  const kcals = logged.map(dayKcal);
  const prot = logged.map((d) => dayOf(d).entries.reduce((a, e) => a + (Number(e.n?.p) || 0), 0));
  const goalK = logged.map((d) => goalsFor(d).kcal).filter((x) => x != null);
  const stepDays = dates.filter((d) => dayOf(d).steps != null);
  const stepGoal = S.settings.goals.steps;
  const sleeps = dates.map((d) => dayOf(d).sleep).filter((x) => x != null);
  const vol = weekVolume(monday);
  const strength = Object.values(S.workouts).filter((x) => x.date >= monday && x.date <= end && x.exercises.length).length;
  const acts = Object.values(S.activities || {}).filter((a) => a.date >= monday && a.date <= end);
  // Medidas: la última de la semana frente a la anterior de cada medida
  const mDates = Object.keys(S.measures).sort();
  const inWeek = mDates.filter((d) => d >= monday && d <= end);
  const measures = [];
  if (inWeek.length) {
    const last = inWeek[inWeek.length - 1];
    for (const m of MEASURES) {
      const v = S.measures[last][m.k];
      if (v == null) continue;
      const prevDate = mDates.filter((d) => d < last && S.measures[d][m.k] != null).pop();
      measures.push({ k: m.k, l: m.l, u: m.u, v, d: prevDate ? v - S.measures[prevDate][m.k] : null });
    }
  }
  return {
    monday, end,
    weight: { avg: w.avg, n: w.n, change: w.avg != null && wPrev.avg != null ? w.avg - wPrev.avg : null },
    kcal: { avg: avgOf(kcals), n: logged.length, est: logged.filter((d) => dayOf(d).est).length, goal: avgOf(goalK), protein: avgOf(prot) },
    steps: { avg: avgOf(stepDays.map((d) => dayOf(d).steps)), n: stepDays.length, hit: stepGoal ? stepDays.filter((d) => dayOf(d).steps >= stepGoal).length : null },
    sleep: { avg: avgOf(sleeps), n: sleeps.length },
    strength: { sessions: strength, sets: vol.sets },
    cardio: { count: acts.length, min: acts.reduce((a, x) => a + (x.min || 0), 0) },
    muscles: MUSCLES.map((m) => ({ k: m.k, l: m.l, v: vol.vol[m.k] })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v),
    measures,
  };
}

/* ---------- informe por periodo ---------- */

// Todas las fechas entre dos días, ambos incluidos
/* ---------- registro mensual ----------
   Mes natural (1 al último día). Pasos por semanas de lunes a domingo recortadas al mes; series por músculo
   en directas (el músculo es principal) e indirectas (es secundario), y la media por semana como en Entreno
   (indirectas media serie, agarre un cuarto); entrenos y evolución del peso. */
export const monthOf = (d) => d.slice(0, 7);
export const monthStart = (ym) => `${ym}-01`;
export function monthEnd(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
}
export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

export function monthReport(ym) {
  const from = monthStart(ym);
  const last = monthEnd(ym);
  const t = today();
  const to = last < t ? last : t; // el mes en curso, hasta hoy
  const running = from <= t && t < last;
  const dates = to >= from ? datesBetween(from, to) : [];

  // Pasos
  const stepGoal = S.settings.goals.steps;
  const stepOf = (d) => { const v = dayOf(d).steps; return v != null && Number.isFinite(Number(v)) ? Number(v) : null; };
  const stepDays = dates.filter((d) => stepOf(d) != null);
  const weeks = [];
  for (const d of dates) {
    const mon = mondayOf(d);
    let wk = weeks[weeks.length - 1];
    if (!wk || wk.mon !== mon) { wk = { mon, from: d, to: d, total: 0, n: 0 }; weeks.push(wk); }
    wk.to = d;
    const v = stepOf(d);
    if (v != null) { wk.total += v; wk.n++; }
  }
  const stepTotal = stepDays.reduce((a, d) => a + stepOf(d), 0);
  const bestDay = stepDays.reduce((b, d) => (b == null || stepOf(d) > stepOf(b) ? d : b), null);

  // Series y entrenos
  const direct = Object.fromEntries(MUSCLES.map((m) => [m.k, 0]));
  const indirect = Object.fromEntries(MUSCLES.map((m) => [m.k, 0]));
  const workouts = Object.values(S.workouts).filter((w) => w.date >= from && w.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.start || '').localeCompare(String(b.start || '')));
  for (const w of workouts) {
    for (const we of w.exercises) {
      const ex = getEx(we.exId);
      const n = setLoad(we.sets) * volFactor(ex);
      if (!ex || !n) continue;
      for (const m of ex.primary) if (KNOWN_MUSCLE.has(m)) direct[m] += n;
      for (const m of ex.secondary) if (KNOWN_MUSCLE.has(m)) indirect[m] += n;
    }
  }
  const vol = periodVolume(from, to);
  const nDays = dates.length || 1;
  const muscles = MUSCLES.map((m) => ({ k: m.k, l: m.l, d: direct[m.k], i: indirect[m.k], wk: (vol.vol[m.k] * 7) / nDays }))
    .filter((x) => x.d > 0 || x.i > 0 || x.wk > 0).sort((a, b) => b.wk - a.wk);
  const durs = workouts.map(workoutDuration).filter((x) => x != null);
  const gyms = new Map();
  for (const w of workouts) { const g = gymOf(w); gyms.set(g, (gyms.get(g) || 0) + 1); }

  // Peso: media de 7 días al primer y al último pesaje del mes
  const allW = Object.keys(S.weights).filter((d) => isDate(d) && Number.isFinite(Number(S.weights[d]))).sort();
  const avg7 = (d) => { const win = allW.filter((x) => x <= d && x > addDays(d, -7)); return win.reduce((a, x) => a + Number(S.weights[x]), 0) / win.length; };
  const wDays = allW.filter((d) => d >= from && d <= to);
  const pts = wDays.map((d) => ({ d, w: Number(S.weights[d]), avg: avg7(d) }));
  const wv = pts.map((x) => x.w);
  const weight = {
    n: pts.length, pts,
    start: pts.length ? pts[0].avg : null, end: pts.length ? pts[pts.length - 1].avg : null,
    change: pts.length >= 2 ? pts[pts.length - 1].avg - pts[0].avg : null,
    min: wv.length ? Math.min(...wv) : null, max: wv.length ? Math.max(...wv) : null,
  };

  return {
    ym, from, to, last, running, days: dates.length,
    steps: { total: stepTotal, n: stepDays.length, avg: stepDays.length ? stepTotal / stepDays.length : null, goal: stepGoal || null,
      hit: stepGoal ? stepDays.filter((d) => stepOf(d) >= stepGoal).length : null, best: bestDay ? { d: bestDay, v: stepOf(bestDay) } : null, weeks },
    sets: { total: vol.sets, muscles },
    workouts: { n: workouts.length, list: workouts, minutes: Math.round(durs.reduce((a, b) => a + b, 0) / 60000),
      gyms: [...gyms.entries()].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n) },
    weight,
  };
}

export function datesBetween(from, to) {
  const out = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}
const dayTotals = (entries) => entries.reduce((a, e) => {
  for (const k of ['kcal', 'p', 'c', 'f']) a[k] += Number(e.n?.[k]) || 0;
  return a;
}, { kcal: 0, p: 0, c: 0, f: 0 });
const byTime = (a, b) => String(a.start || a.at || '').localeCompare(String(b.start || b.at || ''));

// Resumen de un periodo y lo que se hizo cada día (solo los días con algo apuntado)
export function periodReport(from, to) {
  const dates = datesBetween(from, to);
  const n = dates.length;
  const days = [];
  for (const d of dates) {
    const day = dayOf(d);
    const workouts = Object.values(S.workouts).filter((w) => w.date === d && w.exercises?.length).sort(byTime);
    const activities = Object.values(S.activities || {}).filter((a) => a.date === d).sort(byTime);
    const weight = S.weights[d] ?? null;
    const measures = S.measures[d] && MEASURES.some((m) => S.measures[d][m.k] != null) ? S.measures[d] : null;
    const food = day.entries.length ? dayTotals(day.entries) : null;
    const steps = day.steps ?? null;
    const sleep = day.sleep ?? null;
    if (!food && steps == null && sleep == null && weight == null && !workouts.length && !activities.length && !measures) continue;
    days.push({ d, food, est: !!(food && day.est), goals: food ? goalsFor(d) : null, entries: day.entries, steps, sleep, weight, workouts, activities, measures });
  }
  const logged = days.filter((x) => x.food);
  const weights = days.filter((x) => x.weight != null);
  const avgW = (list) => avgOf(list.map((x) => x.weight));
  // Tendencia del peso: media de la primera semana frente a la última (solo con dos semanas o más)
  let trend = null;
  if (n >= 14) {
    const a = weights.filter((x) => x.d < addDays(from, 7));
    const b = weights.filter((x) => x.d > addDays(to, -7));
    if (a.length && b.length) trend = avgW(b) - avgW(a);
  }
  const stepDays = days.filter((x) => x.steps != null);
  const stepGoal = S.settings.goals.steps;
  const sleeps = days.filter((x) => x.sleep != null);
  const vol = periodVolume(from, to);
  const acts = days.flatMap((x) => x.activities);
  return {
    from, to, n, days,
    kcal: { n: logged.length, est: logged.filter((x) => x.est).length, avg: avgOf(logged.map((x) => x.food.kcal)), goal: avgOf(logged.map((x) => x.goals.kcal).filter((v) => v != null)),
      p: avgOf(logged.map((x) => x.food.p)), c: avgOf(logged.map((x) => x.food.c)), f: avgOf(logged.map((x) => x.food.f)) },
    weight: { n: weights.length, avg: avgW(weights), first: weights[0] || null, last: weights[weights.length - 1] || null, trend },
    steps: { n: stepDays.length, avg: avgOf(stepDays.map((x) => x.steps)), hit: stepGoal ? stepDays.filter((x) => x.steps >= stepGoal).length : null },
    sleep: { n: sleeps.length, avg: avgOf(sleeps.map((x) => x.sleep)) },
    strength: { sessions: days.reduce((a, x) => a + x.workouts.length, 0), sets: vol.sets },
    cardio: { count: acts.length, min: acts.reduce((a, x) => a + (Number(x.min) || 0), 0) },
    // Series por músculo: total del periodo y media por semana
    muscles: MUSCLES.map((m) => ({ k: m.k, l: m.l, v: vol.vol[m.k], wk: (vol.vol[m.k] * 7) / n })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v),
  };
}

// Series de un músculo en las últimas n semanas (de la más antigua a la actual)
export function muscleHistory(m, n = 12) {
  const out = [];
  let mon = mondayOf(today());
  for (let i = 0; i < n; i++) {
    const wv = weekVolume(mon);
    out.unshift({ mon, v: wv.vol[m] || 0, kg: wv.ton[m] || 0, kgInd: wv.tonInd[m] || 0 });
    mon = addDays(mon, -7);
  }
  return out;
}

/* ---------- mapa de músculos ---------- */
// Series de un entreno por músculo (1 al principal, 0,5 al secundario), tonelaje directo y qué músculos fueron principales
export function workoutVolume(w) {
  const vol = {};
  const ton = {};
  const tonInd = {};
  const prim = new Set();
  for (const we of w.exercises || []) {
    const ex = getEx(we.exId);
    const n = setLoad(we.sets);
    if (!ex || !n) continue;
    addLoad(vol, ex, we.exId, n, null, '', we);
    addTonnage(ton, tonInd, ex, we.exId, setTonnage(we.sets), we);
    for (const m of ex.primary) prim.add(m);
  }
  return { vol, ton, tonInd, prim };
}
// Entreno: principal = intenso, solo secundario = suave
export function workoutLevels(w) {
  const { vol, prim } = workoutVolume(w);
  return Object.fromEntries(Object.keys(vol).map((m) => [m, prim.has(m) ? 3 : 1]));
}
// Semana: según las series (1-4, 5-9, 10 o más)
export const weekLevels = (vol) => Object.fromEntries(Object.entries(vol).filter(([, v]) => v > 0).map(([m, v]) => [m, v >= 10 ? 3 : v >= 5 ? 2 : 1]));
