/* Import Apple Health locally. Read bounded slices so the full export never enters memory. */
(() => {
  'use strict';

  const activities = {
    Running: 'run', Soccer: 'football', TraditionalStrengthTraining: 'gym',
    FunctionalStrengthTraining: 'gym', CoreTraining: 'gym', MindAndBody: 'meditate'
  };
  const asleep = /^HKCategoryValueSleepAnalysisAsleep(?:Unspecified|Core|Deep|REM)?$/;
  const units = { m: 0.001, km: 1, mi: 1.609344, yd: 0.0009144, ft: 0.0003048 };
  const minuteUnits = { min: 1, s: 1 / 60, hr: 60, h: 60 };
  const round = n => Math.round(n * 1000) / 1000;

  function attributes(tag) {
    const result = Object.create(null);
    for (const match of tag.matchAll(/([^\s=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      result[match[1]] = match[2] ?? match[3];
    }
    return result;
  }

  function interval(a) {
    const stamp = s => {
      if (!s) return NaN;
      const iso = s.replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(?:\.(\d+))? ([+-]\d\d)(\d\d)$/, (_, d, t, f, h, m) =>
        d + 'T' + t + (f ? '.' + f : '') + h + ':' + m);
      return Date.parse(iso);
    };
    const start = stamp(a.startDate), end = stamp(a.endDate);
    return Number.isFinite(start) && end > start ? { start, end, day: a.endDate.slice(0, 10) } : null;
  }

  function amount(value, unit, conversions) {
    const n = Number(value) * conversions[unit];
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function nightlySleep(intervals) {
    // Union overlapping sources and stages. Adjacent fragments belong to the same night
    // if the break is at most two hours. Awake intervals contribute zero minutes.
    const sorted = Array.from(intervals.values()).sort((a, b) => a.start - b.start || b.end - a.end);
    const days = new Map();
    let block;
    function finish() {
      if (block) days.set(block.day, (days.get(block.day) || 0) + block.total);
    }
    for (const next of sorted) {
      if (!block || next.start - block.end > 7200000) {
        finish();
        block = { ...next, total: next.end - next.start };
      } else if (next.end > block.end) {
        block.total += next.end - Math.max(block.end, next.start);
        block.end = next.end;
        block.day = next.day;
      }
    }
    finish();
    return Array.from(days, ([date, ms]) => ({ date, hours: round(ms / 3600000), source: 'Salud' }));
  }

  window.importApple = async function importApple(file) {
    if (!file || !file.size) throw new Error('Seleccione el archivo XML de Salud.');
    const sessions = new Map(), intervals = new Map();
    let workout = null, rootSeen = false, rootClosed = false;

    function addSession(a, type, distance) {
      const time = interval(a);
      if (!time || !type) return;
      const start = new Date(time.start).toISOString();
      const id = 'salud-' + type + '-' + start;
      const minutes = round(amount(a.duration, a.durationUnit, minuteUnits) || (time.end - time.start) / 60000);
      const entry = { id, type, date: a.startDate.slice(0, 10), km: round(distance), minutes, source: 'Salud', start };
      const old = sessions.get(id);
      if (!old || entry.km > old.km || (entry.km === old.km && minutes > old.minutes)) sessions.set(id, entry);
    }

    function finishWorkout() {
      if (workout) addSession(workout.a, workout.type, workout.km);
      workout = null;
    }

    function process(tag) {
      if (/^<HealthData(?:\s|>)/.test(tag)) { rootSeen = true; return; }
      if (/^<\/HealthData\s*>/.test(tag)) { rootClosed = true; return; }
      if (!rootSeen || rootClosed) return;
      if (/^<Workout\s/.test(tag)) {
        const a = attributes(tag);
        const type = activities[(a.workoutActivityType || '').replace(/^HKWorkoutActivityType/, '')];
        workout = type ? { a, type, km: amount(a.totalDistance, a.totalDistanceUnit, units) } : null;
        if (tag.endsWith('/>')) finishWorkout();
      } else if (tag.startsWith('</Workout>')) {
        finishWorkout();
      } else if (workout && /^<WorkoutStatistics\s/.test(tag)) {
        const a = attributes(tag);
        if (a.type === 'HKQuantityTypeIdentifierDistanceWalkingRunning') {
          workout.km = Math.max(workout.km, amount(a.sum, a.unit, units));
        }
      } else if (/^<Record\s/.test(tag) && (tag.includes('SleepAnalysis') || tag.includes('MindfulSession'))) {
        const a = attributes(tag);
        if (a.type === 'HKCategoryTypeIdentifierSleepAnalysis' && asleep.test(a.value)) {
          const time = interval(a);
          if (time) intervals.set(time.start + '/' + time.end, time);
        } else if (a.type === 'HKCategoryTypeIdentifierMindfulSession') {
          addSession(a, 'meditate', 0);
        }
      }
    }

    const chunkSize = 262144, decoder = new TextDecoder();
    let buffer = '';
    for (let offset = 0; offset < file.size; offset += chunkSize) {
      const bytes = await file.slice(offset, offset + chunkSize).arrayBuffer();
      if (!offset && new Uint8Array(bytes)[0] === 0x50 && new Uint8Array(bytes)[1] === 0x4b) {
        throw new Error('Descomprima el ZIP en Archivos y seleccione el XML que contiene los datos de Salud.');
      }
      buffer += decoder.decode(bytes, { stream: offset + chunkSize < file.size });
      let position = 0;
      while (position < buffer.length) {
        const start = buffer.indexOf('<', position);
        if (start === -1) { position = buffer.length; break; }
        const comment = buffer.startsWith('<!--', start);
        const end = buffer.indexOf(comment ? '-->' : '>', start + 1);
        if (end === -1) { position = start; break; }
        position = end + (comment ? 3 : 1);
        if (!comment) process(buffer.slice(start, position));
      }
      buffer = buffer.slice(position);
      if (buffer.length > 4194304) throw new Error('El XML contiene una etiqueta demasiado grande.');
    }
    if (!rootSeen || !rootClosed) throw new Error('Elija el XML completo exportado desde Salud.');
    return { sessions: Array.from(sessions.values()), sleep: nightlySleep(intervals) };
  };
})();
