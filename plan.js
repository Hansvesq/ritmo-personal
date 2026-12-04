(() => {
  'use strict';
  const dayMs = 86400000;
  const minutesMs = 60000;
  const dayNumber = date => Date.parse(date + 'T00:00:00Z') / dayMs;
  const positive = value => Number.isFinite(Number(value)) && Number(value) > 0;
  const median = values => {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  };

  function suggest(state, dateISO) {
    const day = dayNumber(dateISO);
    const weekStart = day - (new Date(day * dayMs).getUTCDay() + 6) % 7;
    const runs = (state.sessions || []).filter(session =>
      session.type === 'run' && positive(session.km) && dayNumber(session.date) < day
    ).sort((a, b) => a.date.localeCompare(b.date));
    const firstRun = !runs.some(session => dayNumber(session.date) >= weekStart);
    const recent = runs.filter(session => day - dayNumber(session.date) <= 28);
    const previous = recent.filter(session => dayNumber(session.date) < weekStart);
    const lastWeek = previous.filter(session => dayNumber(session.date) >= weekStart - 7);
    const goal = positive(state.goal?.km) ? Number(state.goal.km) : 21.0975;
    const remaining = dayNumber(state.goal?.date) - day;
    let base = previous.length ? Math.max(...previous.map(session => Number(session.km))) : 3;
    let reason = 'Empiece a un ritmo que le permita conversar. Puede alternar trote y caminata.';
    if (!previous.length && recent.length) {
      base = Math.min(3, Math.max(...recent.map(session => Number(session.km))));
      reason = 'Use su primera carrera registrada como referencia para esta salida.';
    }
    if (previous.length) {
      reason = 'Mantenga una distancia que ya haya completado con comodidad.';
      if (lastWeek.length >= 2) {
        const longest = Math.max(...lastWeek.map(session => Number(session.km)));
        base = Math.min(base, longest) + Math.min(0.5, longest * 0.08);
        reason = 'Completó dos carreras la semana pasada. Si se siente bien, pruebe una distancia ligeramente mayor.';
      }
    }
    if (runs.length && !recent.length) {
      base = Math.min(3, Number(runs.at(-1).km));
      reason = 'Después de varias semanas sin registrar carreras, retome con una salida corta.';
    }
    if (firstRun) base *= 0.85;
    if (remaining >= 0 && remaining < 7) {
      base *= 0.8;
      reason = 'Su meta está cerca. Esta salida es corta para dejar margen de recuperación.';
    }
    const lastRun = runs.at(-1);
    if (lastRun && dayNumber(lastRun.date) === day - 1) {
      base *= 0.75;
      reason = 'Corrió ayer. Puede mover esta salida a otro día o hacerla corta y suave.';
    }
    const nights = (state.sleep || []).filter(entry => positive(entry.hours) && dayNumber(entry.date) <= day);
    const latest = nights.filter(entry => dayNumber(entry.date) >= day - 1).sort((a,b) => b.date.localeCompare(a.date))[0];
    const baseline = latest ? nights.filter(entry => entry.date < latest.date && day - dayNumber(entry.date) <= 21) : [];
    if (latest && (latest.hours < 6 || (baseline.length >= 5 && latest.hours < median(baseline.map(n => Number(n.hours))) - 1.5))) {
      base *= 0.8;
      reason = 'Registró una noche corta. La sugerencia baja hoy y puede elegir caminar o descansar.';
    }
    return { km: Math.min(goal, Math.max(0.1, Math.round(base * 10) / 10)), reason };
  }

  function sameWorkout(a, b) {
    if (a.source === b.source || a.type !== b.type || !a.start || !b.start) return false;
    const difference = Math.abs(Date.parse(a.start) - Date.parse(b.start));
    if (difference === 0) return true;
    if (!(difference <= 3 * minutesMs) || !positive(a.minutes) || !positive(b.minutes)) return false;
    return Math.abs(a.minutes - b.minutes) <= Math.max(1, Math.min(a.minutes, b.minutes) * 0.15);
  }

  function merge(state, payload) {
    const imported = new Map();
    for (const session of [...(state.sessions || []), ...(payload.sessions || [])]) {
      if (session.id == null || !session.date || !session.type) continue;
      const key = JSON.stringify([session.source, session.id]);
      const prior = imported.get(key);
      const entry = { ...session };
      if (prior) {
        for (const field of ['km', 'minutes']) {
          if (!positive(entry[field]) && positive(prior[field])) entry[field] = prior[field];
        }
      }
      imported.set(key, entry);
    }
    const priority = source => source === 'Fitbit' ? 2 : source === 'Salud' ? 1 : 0;
    const ordered = [...imported.values()].sort((a, b) => priority(b.source) - priority(a.source));
    const sessions = [];
    const byStart = new Map();
    for (const session of ordered) {
      const bucket = Math.floor(Date.parse(session.start) / (3 * minutesMs));
      let match;
      if (Number.isFinite(bucket)) {
        for (let index = bucket - 1; index <= bucket + 1 && !match; index++) {
          match = byStart.get(index)?.find(other => sameWorkout(other, session));
        }
      }
      if (match) {
        for (const field of ['km', 'minutes']) if (!positive(match[field]) && positive(session[field])) match[field] = session[field];
      } else {
        const entry = { ...session };
        sessions.push(entry);
        if (Number.isFinite(bucket)) {
          if (!byStart.has(bucket)) byStart.set(bucket, []);
          byStart.get(bucket).push(entry);
        }
      }
    }
    const nights = new Map();
    for (const night of [...(state.sleep || []), ...(payload.sleep || [])]) {
      if (!night.date || !positive(night.hours) || Number(night.hours) > 24) continue;
      const prior = nights.get(night.date);
      if (!prior || priority(night.source) >= priority(prior.source)) nights.set(night.date, night);
    }
    return {
      ...state,
      sessions: sessions.sort((a,b) => a.date.localeCompare(b.date)),
      sleep: [...nights.values()].sort((a,b) => a.date.localeCompare(b.date))
    };
  }
  window.RitmoPlan = { suggest, merge };
})();
