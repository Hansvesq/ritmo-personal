// Google Health v4 · all API requests go directly from the browser to Google.
(() => {
  'use strict';
  const base = 'https://health.googleapis.com/v4/users/me/';
  const prefix = 'https://www.googleapis.com/auth/googlehealth.';
  const scopes = {
    sessions: prefix + 'activity_and_fitness.readonly',
    sleep: prefix + 'sleep.readonly'
  };
  let access = null;
  let inFlight = null;
  let lastSync = 0;
  let generation = 0;
  const sessionExpired = 'Tu sesión de Google venció. Tocá Conectar Fitbit para actualizar los datos.';
  const workouts = {
    RUNNING: 'run', TRAIL_RUN: 'run', JOGGING: 'run', TREADMILL: 'run',
    SOCCER: 'football', WEIGHTS: 'gym', WEIGHT_MACHINES: 'gym',
    WEIGHTLIFTING: 'gym', STRENGTH_TRAINING: 'gym', CIRCUIT_TRAINING: 'gym', TRX: 'gym'
  };

  function localDate(date) {
    const pad = n => String(n).padStart(2, '0');
    return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
  }

  function recordedDate(interval, side) {
    const t = Date.parse(interval?.[side + 'Time']);
    if (!Number.isFinite(t)) return null;
    const offset = parseFloat(interval[side + 'UtcOffset']);
    return Number.isFinite(offset)
      ? new Date(t + offset * 1000).toISOString().slice(0, 10)
      : localDate(new Date(t));
  }

  function parseSession(point) {
    const e = point.exercise;
    const type = workouts[e?.exerciseType];
    if (!type) return null;
    const date = recordedDate(e.interval, 'start');
    if (!date) return null;
    const start = new Date(e.interval.startTime).toISOString();
    const elapsed = (Date.parse(e.interval.endTime) - Date.parse(start)) / 1000;
    const active = parseFloat(e.activeDuration);
    const seconds = Number.isFinite(active) ? active : elapsed;
    const mm = Number(e.metricsSummary?.distanceMillimeters);
    return {
      id: 'fitbit-' + (point.dataPointName || point.name || type + '-' + start), type, date, start,
      km: Number.isFinite(mm) && mm >= 0 ? mm / 1000000 : null,
      minutes: Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds / 60) : null,
      source: 'Fitbit'
    };
  }

  function parseSleep(points) {
    const totals = new Map();
    for (const {sleep} of points) {
      const date = recordedDate(sleep?.interval, 'end');
      const minutes = Number(sleep?.summary?.minutesAsleep ?? NaN);
      if (date && minutes > 0) totals.set(date, (totals.get(date) || 0) + minutes);
    }
    return Array.from(totals, ([date, minutes]) => ({
      date, hours: minutes / 60, source: 'Fitbit'
    }));
  }

  function valid() {
    return Boolean(access && Date.now() < access.until);
  }

  async function read(url, session) {
    if (session !== access || !valid()) throw new Error(sessionExpired);
    const response = await fetch(url, {
      headers: {Authorization: 'Bearer ' + session.token}, cache: 'no-store',
      credentials: 'omit', referrerPolicy: 'no-referrer'
    });
    if (session !== access) throw new Error('La conexión con Fitbit cambió.');
    if (response.ok) return response.json();
    if (response.status === 401) {
      access = null;
      throw new Error(sessionExpired);
    }
    const detail = await response.json().catch(() => ({}));
    const reason = detail.error?.details?.find(d => d.reason)?.reason;
    if (reason === 'ACCOUNT_NOT_LINKED') {
      throw new Error('Abrí Google Health en el iPhone y vinculá la cuenta de tu Fitbit antes de conectarla aquí.');
    }
    if (response.status === 403) throw new Error('Google denegó el acceso. Revisá la API, los permisos y el usuario de prueba en Google Cloud.');
    if (response.status === 429) throw new Error('Google alcanzó su límite de consultas. Volvé a intentarlo en unos minutos.');
    throw new Error('Google Health no pudo entregar los datos (HTTP ' + response.status + ').');
  }

  async function query(kind, range, session) {
    const field = kind === 'sleep' ? 'sleep.interval.civil_end_time' : 'exercise.interval.civil_start_time';
    const url = new URL(base + 'dataTypes/' + kind + '/dataPoints:reconcile');
    url.searchParams.set('pageSize', '25');
    url.searchParams.set('filter', field + ' >= "' + range.from + '" AND ' + field + ' < "' + range.to + '"');
    const points = [];
    const seen = new Set();
    while (true) {
      const page = await read(url, session);
      points.push(...(page.dataPoints || []));
      if (!page.nextPageToken) break;
      if (seen.has(page.nextPageToken)) throw new Error('Google devolvió una página repetida. Intentá sincronizar de nuevo.');
      seen.add(page.nextPageToken);
      url.searchParams.set('pageToken', page.nextPageToken);
    }
    return points;
  }

  async function synchronize(session) {
    const first = new Date();
    const end = new Date();
    first.setDate(first.getDate() - 27);
    end.setDate(end.getDate() + 1);
    const range = {from: localDate(first), to: localDate(end)};
    const result = {sessions: [], sleep: [], provided: {sessions: false, sleep: false}, warnings: [], range};
    const labels = {sessions: 'Actividad', sleep: 'Sueño'};
    await Promise.all(Object.entries(scopes).map(async ([key, scope]) => {
      if (!session.granted.includes(scope)) {
        result.warnings.push(labels[key] + ' sin permiso de lectura.');
        return;
      }
      try {
        const points = await query(key === 'sessions' ? 'exercise' : 'sleep', range, session);
        result[key] = key === 'sessions' ? points.map(parseSession).filter(Boolean) : parseSleep(points);
        result.provided[key] = true;
      } catch (error) {
        result.warnings.push(labels[key] + '. ' + error.message);
      }
    }));
    if (session !== access) throw new Error(sessionExpired);
    if (!Object.values(result.provided).some(Boolean)) throw new Error(result.warnings.join(' '));
    lastSync = Date.now();
    return result;
  }

  window.fitbitSync = function () {
    if (!valid()) return Promise.reject(new Error(sessionExpired));
    if (!inFlight) {
      const run = synchronize(access);
      inFlight = run;
      run.then(clear, clear);
      function clear() { if (inFlight === run) inFlight = null; }
    }
    return inFlight;
  };

  window.fitbitConnect = function (clientId) {
    if (!/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
      return Promise.reject(new Error('Ingresá el ID de cliente web que termina en .apps.googleusercontent.com.'));
    }
    const gis = window.google?.accounts?.oauth2;
    if (!gis) return Promise.reject(new Error('Google aún no cargó. Revisá tu conexión y volvé a tocar Conectar Fitbit.'));
    const requestId = ++generation;
    return new Promise((resolve, reject) => {
      const client = gis.initTokenClient({
        client_id: clientId, scope: Object.values(scopes).join(' '),
        include_granted_scopes: false,
        error_callback: () => reject(new Error('Se cerró o bloqueó la ventana de Google. Volvé a intentarlo en Safari.')),
        callback: async response => {
          if (requestId !== generation) return reject(new Error('La conexión cambió.'));
          if (response.error || !response.access_token) return reject(new Error('Google no concedió acceso. Podés volver a conectar cuando quieras.'));
          const granted = (response.scope || '').split(/\s+/);
          if (!Object.values(scopes).some(scope => granted.includes(scope))) {
            return reject(new Error('Elegí al menos un permiso de lectura en Google para sincronizar.'));
          }
          const session = {token: response.access_token, granted, until: Date.now() + (Number(response.expires_in) - 15) * 1000};
          access = session;
          inFlight = null;
          try {
            const identity = await read(base + 'identity', session);
            const ownerKey = 'ritmo-fitbit-owner:' + location.pathname.replace(/\/index\.html$/, '/');
            const owner = localStorage.getItem(ownerKey);
            if (!identity.healthUserId || (owner && owner !== identity.healthUserId)) {
              throw new Error('Usá la cuenta Fitbit de este diario para conservar tu historial personal.');
            }
            const result = await window.fitbitSync();
            localStorage.setItem(ownerKey, identity.healthUserId);
            resolve(result);
          } catch (error) {
            if (access === session) access = null;
            reject(error);
          }
        }
      });
      client.requestAccessToken({prompt: ''});
    });
  };

  window.fitbitDisconnect = function () {
    const session = access;
    ++generation;
    access = null;
    inFlight = null;
    lastSync = 0;
    if (session) window.google?.accounts?.oauth2?.revoke(session.token, () => {});
  };

  window.fitbitActive = valid;
  function onForeground() {
    if (document.hidden || !valid() || inFlight || Date.now() - lastSync < 60000) return;
    window.fitbitSync().then(detail => {
      window.dispatchEvent(new CustomEvent('fitbitdata', {detail}));
    }, error => {
      window.dispatchEvent(new CustomEvent('fitbiterror', {detail: error.message}));
    });
  }
  document.addEventListener('visibilitychange', onForeground);
  window.addEventListener('pageshow', onForeground);
})();
