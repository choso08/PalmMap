// Runs the app's trip planning (`planBusTrips`, in src/services/transit.ts)
// against the real Carris Metropolitana API.
//
// It exists because the environment where the code is written cannot reach the
// API, and simulations with made-up data let through what only real data shows.
// It runs in the timetables workflow, mode `trajetos`: the code is compiled to
// JavaScript and this file calls it with pairs of real places.
const Module = require('module');
const path = require('path');

const original = Module._load;
Module._load = function (pedido, ...resto) {
  // The only Expo module in the way: the phone's language.
  if (pedido === 'expo-localization') {
    return { getLocales: () => [{ languageCode: 'pt', languageTag: 'pt-PT' }] };
  }
  // `config.ts` asks which platform it runs on: a phone's answer.
  if (pedido === 'react-native') {
    return { Platform: { OS: 'android', select: (o) => o.android ?? o.default } };
  }
  // Files on the phone (stored timetables, the kept stop list): none here,
  // so every question goes to the real service.
  if (pedido === 'expo-file-system') {
    class Directory {
      get exists() {
        return false;
      }
      list() {
        return [];
      }
      create() {}
    }
    class File {
      get exists() {
        return false;
      }
      write() {}
      delete() {}
      textSync() {
        return '';
      }
    }
    return { Directory, File, Paths: { document: '', cache: '' } };
  }
  // The performance log listens to the app's state; network state for downloads.
  if (pedido === 'react-native') {
    return {
      AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
      Platform: { OS: 'android' },
    };
  }
  // Downloads' bookkeeping (`systemDownload.ts`, imported by the timetables):
  // a memory store, and no native modules.
  if (pedido === '@react-native-async-storage/async-storage') {
    const kept = new Map();
    const store = {
      getItem: async (k) => (kept.has(k) ? kept.get(k) : null),
      setItem: async (k, v) => void kept.set(k, v),
      removeItem: async (k) => void kept.delete(k),
    };
    return { __esModule: true, default: store, ...store };
  }
  if (pedido === 'expo') {
    return { requireOptionalNativeModule: () => null };
  }
  // `accountKeys.ts` has a hook; nothing here renders.
  if (pedido === 'react') {
    return { useEffect: () => undefined, useState: (v) => [typeof v === 'function' ? v() : v, () => undefined] };
  }
  if (pedido === 'expo-network') {
    return { getNetworkStateAsync: async () => ({ type: 'NONE' }), NetworkStateType: { WIFI: 'WIFI' } };
  }
  return original.call(this, pedido, ...resto);
};

const pasta = process.argv[2];
const transit = require(path.join(pasta, 'services/transit.js'));
const geo = require(path.join(pasta, 'utils/geometry.js'));

const PARES = [
  ['Almada centro → Cacilhas', [38.6790, -9.1569], [38.6876, -9.1487]],
  ['Almada centro → Costa da Caparica', [38.6790, -9.1569], [38.6413, -9.2358]],
  ['Seixal → Barreiro', [38.6406, -9.1015], [38.6630, -9.0726]],
  ['Oeiras → Cascais', [38.6913, -9.3100], [38.6979, -9.4215]],
  ['Amadora → Sintra', [38.7538, -9.2308], [38.8003, -9.3808]],
  ['Almada Pragal → Damaia (needs a change)', [38.6655, -9.1765], [38.7465, -9.2155]],
  ['Seixal → Montijo (needs a change)', [38.6406, -9.1015], [38.7066, -8.9738]],
  ['Granja (Caparica) → Estefânia', [38.6656, -9.1996], [38.7325, -9.1410]],
];

const hora = (u) => new Date(u * 1000).toLocaleTimeString('pt-PT', { timeZone: 'Europe/Lisbon' });

(async () => {
  // `sondar: eta` in `trajetos` mode: only the arrival-estimate study.
  // `sondar: fuel`: the app's DGEG fuel prices (`fuelPricesAt`), real answers.
  if (process.env.PROBE_ONLY === 'fuel') {
    const fuel = require(path.join(pasta, 'services/fuelPrices.js'));
    const spots = [
      // A station DGEG lists (Intermarché, Arruda dos Vinhos), 40 m off its point.
      ['station, 40 m off', 38.99838, -9.08514],
      ['Rossio (no station within 150 m)', 38.7139, -9.1394],
      ['Madrid (outside Portugal)', 40.4168, -3.7038],
      // France, Austria, Slovenia, Croatia (`europeFuel.ts`): stations their services listed.
      ['Paris, Rue Bailleul (France)', 48.8610, 2.3410],
      ['Wien, Rechte Wienzeile 43 (Austria)', 48.19640, 16.35881],
      ['Ljubljana, Tivolska (Slovenia)', 46.05807, 14.50345],
      ['Klinca Sela (Croatia)', 45.68465, 15.74891],
      ['Paris, Notre-Dame (no station within 150 m)', 48.8530, 2.3499],
    ];
    for (const [name, lat, lon] of spots) {
      const t = Date.now();
      try {
        const r = await fuel.fuelPricesAt({ latitude: lat, longitude: lon });
        console.log(`${name}: ${Date.now() - t} ms`, JSON.stringify(r));
      } catch (error) {
        console.log(`${name}: FAILED`, error && error.message);
      }
    }
    process.exit(0);
  }
  // `sondar: refuel`: stops for fuel or charging on real long drives.
  if (process.env.PROBE_ONLY === 'refuel') {
    const refuel = require(path.join(pasta, 'services/refuelStops.js'));
    const axios = require('axios');
    const drives = [
      ['Lisboa → Porto, diesel 300 km, half tank, cheapest', [38.7253, -9.15], [41.1496, -8.611], 'diesel', 300, 0.5, 'cheapest'],
      ['Lisboa → Porto, diesel 300 km, half tank, on the way', [38.7253, -9.15], [41.1496, -8.611], 'diesel', 300, 0.5, 'onTheWay'],
      ['Lisboa → Faro, electric 200 km, full, fastest', [38.7253, -9.15], [37.0194, -7.9304], 'electric', 200, 1, 'cheapest'],
      ['Lisboa → Madrid, petrol95 400 km, 3/4, cheapest', [38.7253, -9.15], [40.4168, -3.7038], 'petrol95', 400, 0.75, 'cheapest'],
      ['Lyon → Marseille, diesel 300 km, half tank, cheapest', [45.7640, 4.8357], [43.2965, 5.3698], 'diesel', 300, 0.5, 'cheapest'],
      ['Wien → Zagreb, petrol95 250 km, half tank, cheapest', [48.2082, 16.3738], [45.8150, 15.9819], 'petrol95', 250, 0.5, 'cheapest'],
      ['Ljubljana → Split, diesel 250 km, half tank, cheapest', [46.0569, 14.5058], [43.5081, 16.4402], 'diesel', 250, 0.5, 'cheapest'],
    ];
    for (const [name, a, b, fuel, km, level, pref] of drives) {
      try {
        const url = `https://routing.openstreetmap.de/routed-car/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson`;
        const { data } = await axios.get(url, { headers: { 'User-Agent': 'PalmMap/1.0 (personal project; https://github.com/choso08/PalmMap)' }, timeout: 60000 });
        const r = data.routes[0];
        const route = {
          coordinates: r.geometry.coordinates.map(([lon, lat]) => ({ latitude: lat, longitude: lon })),
          distanceMeters: r.distance,
          durationSeconds: r.duration,
        };
        const t = Date.now();
        const plan = await refuel.planRefuelStops(route, fuel, km, level, pref);
        console.log(`\n${name}: ${(r.distance / 1000).toFixed(0)} km, ${Date.now() - t} ms, short=${plan.short}`);
        for (const s of plan.stops) {
          console.log(`  ${s.name} | ${s.address} | ${s.category ?? ''} | ${s.coordinates.latitude.toFixed(4)},${s.coordinates.longitude.toFixed(4)}`);
        }
      } catch (error) {
        console.log(`${name}: FAILED`, error && error.message);
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    process.exit(0);
  }
  if (process.env.PROBE_ONLY === 'eta') {
    try {
      await require('./probe-eta.js')(pasta);
    } catch (error) {
      console.log('ETA study failed:', error && error.message);
    }
    process.exit(0);
  }
  // A bus tapped on the map (`vehicleTrip` + `vehicleProgress`): where it is
  // on its way, the next stop and the times after.
  try {
    const vehicles = require(path.join(pasta, 'services/vehicles.js'));
    const lista = await vehicles.liveVehicles();
    console.log(`\n=== Live buses: ${lista.length} ===`);
    for (const v of lista.slice(0, 4)) {
      try {
        const trip = await transit.vehicleTrip(v);
        const p = transit.vehicleProgress(trip, v);
        const at = p.atIndex >= 0 ? `AT ${trip.stops[p.atIndex].name}` : 'moving';
        console.log(`  ${v.line} → ${trip.headsign} [${v.stopId} ${v.atStop ? 'stopped' : 'transit'}] ${at};`,
          `exact trip ${trip.exactTrip}, delay ${p.delaySeconds === null ? '-' : Math.round(p.delaySeconds)} s,`,
          `shape ahead ${p.shapeAhead.length} pts of ${trip.shape.length}, age ${v.ageSeconds} s`);
        console.log('    next:', trip.stops.slice(p.nextIndex, p.nextIndex + 5)
          .map((s, k) => `${p.etas[k] ? hora(p.etas[k]) : '--'} ${s.name}`).join(' | '));
        console.log('    passed:', trip.stops.slice(Math.max(0, p.nextIndex - 3), p.nextIndex - (p.atIndex >= 0 ? 1 : 0)).map((s) => s.name).join(' | '),
          '· now', hora(Date.now() / 1000));
      } catch (erro) {
        console.log(`  ${v.line} ERRO:`, erro && erro.message);
      }
    }
  } catch (erro) {
    console.log('vehicles ERRO:', erro && erro.message);
  }

  for (const [nome, [la, lo], [lb, lob]] of PARES) {
    const origem = { latitude: la, longitude: lo };
    const destino = { latitude: lb, longitude: lob };
    console.log(`\n=== ${nome} ===`);
    try {
      const perto = await transit.nearbyStops(origem, 3);
      console.log('  stops near the origin:', (perto || []).map((p) => `${p.id} ${p.name} (${Math.round(p.meters)} m)`).join(' | '));
      if (perto && perto[0]) {
        const horas = await transit.arrivalsAt(perto[0].id);
        console.log(`  next at ${perto[0].id}:`, horas.map((h) => `${h.line}@${h.time}${h.live ? '*' : ''}`).join(' '));
        // The line journey a tap shows (`lineJourney`): stops ahead, times, where to get off.
        if (horas[0]) {
          try {
            const j = await transit.lineJourney(horas[0], perto[0].id, destino);
            console.log(`  journey of ${j.line} → ${j.headsign} (colour ${j.colour}, alight ${j.alightIndex}):`,
              j.stops.map((s) => `${s.time ?? '--:--'} ${s.name}`).join(' | '));
          } catch (erro) {
            console.log('  journey ERRO:', erro && erro.message);
          }
        }
      }
      const t0 = Date.now();
      const trajetos = await transit.planBusTrips(origem, destino);
      console.log(`  planBusTrips (${Date.now() - t0} ms):`, trajetos === null ? 'null (no stops)' : `${trajetos.length} trips`);
      for (const t of trajetos || []) {
        const via = t.change
          ? ` | change at ${t.change.at.name} ${hora(t.change.arrivesAt)}${t.change.boardAt.id !== t.change.at.id ? ` → ${t.change.boardAt.name} (${Math.round(t.change.walkMeters)} m)` : ''} → ${t.change.line} ${t.change.headsign} ${hora(t.change.departsAt)}`
          : '';
        console.log(`    ${t.line} ${t.headsign}: ${t.from.name} ${hora(t.departsAt)}${via} → ${t.to.name} ${hora(t.arrivesAt)} (${t.stops} stops${t.live ? ', live' : ''})`);
      }
      // The stops a started trip rides through (`carrisRide`, for the guide).
      const comRef = (trajetos || []).find((t) => t.ride && t.ride.source === 'carris');
      if (comRef) {
        try {
          const ate = comRef.change ? comRef.change.arrivesAt : comRef.arrivesAt;
          const r = await transit.carrisRide(comRef.ride, comRef.departsAt, ate);
          console.log(`  ride of ${comRef.line} (${r.length} stops):`,
            r.map((s) => `${s.name}@${s.unix ? hora(s.unix) : '?'}`).join(' > '));
          if (r.length >= 2) {
            const shape = await transit.carrisRideShape(comRef.ride, r[0].coordinates, r[r.length - 1].coordinates);
            const ends = shape.length ? `starts ${Math.round(geo.distanceMeters(shape[0], r[0].coordinates))} m, ends ${Math.round(geo.distanceMeters(shape[shape.length - 1], r[r.length - 1].coordinates))} m from the stops` : '';
            console.log(`  shape of the ride: ${shape.length} points ${ends}`);
          }
        } catch (erro) {
          console.log('  ride ERRO:', erro && erro.message);
        }
      }
    } catch (erro) {
      console.log('  ERRO:', erro && erro.message, erro && erro.status);
    }
  }

  // The timetable fallback (`timetableBusTrips`): the next buses from the
  // lines' patterns when the live arrivals give nothing (author's photo, Pêra
  // de Cima, 20 November 2026). The destination is the stop named so.
  try {
    const axios = require('axios');
    const r = await axios.get('https://api.carrismetropolitana.pt/v2/stops', { timeout: 60000 });
    const todas = (r.data || []).filter((s) => /p[êe]ra\b/i.test((s.long_name || s.name || '').normalize('NFC')));
    const pera = [...todas.filter((s) => /cima/i.test(s.long_name || s.name || '')), ...todas.filter((s) => !/cima/i.test(s.long_name || s.name || ''))].slice(0, 8);
    console.log(`\n=== Pêra de Cima stops: ${pera.map((s) => `${s.id} ${s.long_name} ${s.lat},${s.lon} [${(s.line_ids || []).join(',')}]`).join(' | ')}`);
    {
      // Rua Azinhaga de Pêra (line 3033), by Pêra de Cima.
      const destino = { latitude: 38.661144, longitude: -9.214555 };
      for (const [nome, [la, lo]] of [['Granja', [38.6656, -9.1996]], ['Almada centro', [38.6790, -9.1569]], ['Costa da Caparica', [38.6413, -9.2358]], ['Seixal (one change)', [38.6406, -9.1015]], ['Amadora (one change)', [38.7538, -9.2308]]]) {
        const origem = { latitude: la, longitude: lo };
        const vivo = await transit.planBusTrips(origem, destino).catch((e) => `ERRO ${e && e.message}`);
        console.log(`  ${nome} → Pêra de Cima live:`, Array.isArray(vivo) ? vivo.map((t) => `${t.line} ${hora(t.departsAt)}`).join(' ') || '0' : vivo);
        for (const at of [Date.now() / 1000, Date.now() / 1000 + 12 * 3600]) {
          const t0 = Date.now();
          const tt = await transit.timetableBusTrips(origem, destino, at).catch((e) => `ERRO ${e && e.message}`);
          console.log(`  timetable from ${new Date(at * 1000).toLocaleString('pt-PT', { timeZone: 'Europe/Lisbon' })} (${Date.now() - t0} ms):`,
            Array.isArray(tt) ? tt.map((t) => `${t.line} ${new Date(t.departsAt * 1000).toLocaleString('pt-PT', { timeZone: 'Europe/Lisbon' })} ${t.from.name}${t.change ? ` | ${t.change.at.name} ${hora(t.change.arrivesAt)} → ${t.change.line} ${hora(t.change.departsAt)}` : ''} → ${t.to.name} ${hora(t.arrivesAt)} (${t.stops} st)`).join(' | ') || '0' : tt);
        }
      }
    }
  } catch (erro) {
    console.log('  timetable ERRO:', erro && erro.message);
  }

  // Bus then metro (busToPoints), with the metro stations from Carris's own
  // list standing in for the stored timetables the phone would use.
  try {
    const axios = require('axios');
    const r = await axios.get('https://api.carrismetropolitana.pt/v2/facilities/subway_stations', { timeout: 30000 });
    const points = (r.data || []).map((s) => ({ coordinates: { latitude: Number(s.lat), longitude: Number(s.lon) }, name: s.name }));
    const origem = { latitude: 38.6656, longitude: -9.1996 };
    const destino = { latitude: 38.7325, longitude: -9.1410 };
    const halves = await transit.busToPoints(origem, destino, points);
    console.log(`\n=== Granja → Estefânia, bus to a metro station: ${halves.length} legs ===`);
    for (const h of halves.slice(0, 8)) {
      console.log(`    ${h.trip.line} ${h.trip.headsign}: ${h.trip.from.name} ${hora(h.trip.departsAt)} → ${h.trip.to.name} ${hora(h.trip.arrivesAt)} | metro ${points[h.point].name} (${Math.round(h.walkMeters)} m)`);
    }
  } catch (erro) {
    console.log('  mixed ERRO:', erro && erro.message);
  }
  // The app's timers (performance watchdog) would keep Node alive for ever.
  process.exit(0);
})();

// Diagnosis: why a pattern's trips do not match between a departure stop and
// an arrival stop. For each pattern common to both it shows how many arrivals
// each end has, the stop_sequence values and the first and last times — which
// is what matching by order needs to agree.
async function diagnostico() {
  const axios = require('axios');
  const get = async (id) => {
    try {
      const r = await axios.get(`https://api.carrismetropolitana.pt/v2/arrivals/by_stop/${id}`, { timeout: 30000 });
      return Array.isArray(r.data) ? r.data : [];
    } catch (e) {
      return [];
    }
  };
  const hora = (u) => new Date(u * 1000).toLocaleTimeString('pt-PT', { timeZone: 'Europe/Lisbon' });
  const pares = [
    ['Almada → Cacilhas', [38.6790, -9.1569], [38.6876, -9.1487]],
    ['Seixal → Barreiro', [38.6406, -9.1015], [38.6630, -9.0726]],
  ];
  for (const [nome, [la, lo], [lb, lob]] of pares) {
    console.log(`\n### Diagnosis ${nome}`);
    const saidas = (await transit.nearbyStops({ latitude: la, longitude: lo }, 3)) || [];
    const chegadas = (await transit.nearbyStops({ latitude: lb, longitude: lob }, 3)) || [];
    const porParagem = new Map();
    for (const s of [...saidas, ...chegadas]) porParagem.set(s.id, await get(s.id));
    const resumo = (lista, padrao) => {
      const d = lista.filter((p) => p.pattern_id === padrao);
      const seqs = [...new Set(d.map((p) => p.stop_sequence))];
      const horas = d.map((p) => p.scheduled_arrival_unix).filter((u) => typeof u === 'number').sort((a, b) => a - b);
      return `${d.length} passagens, seq ${seqs.join('/')}, ${horas.length ? hora(horas[0]) + '…' + hora(horas[horas.length - 1]) : '—'}`;
    };
    let comuns = 0;
    for (const s of saidas) {
      for (const c of chegadas) {
        const pa = new Set(porParagem.get(s.id).map((p) => p.pattern_id));
        const pc = new Set(porParagem.get(c.id).map((p) => p.pattern_id));
        for (const padrao of pa) {
          if (!pc.has(padrao)) continue;
          comuns += 1;
          if (comuns > 8) continue;
          console.log(`  ${padrao}: partida ${s.id} [${resumo(porParagem.get(s.id), padrao)}] | chegada ${c.id} [${resumo(porParagem.get(c.id), padrao)}]`);
        }
      }
    }
    console.log(`  patterns common to a departure and an arrival: ${comuns}`);
    const a = porParagem.get(saidas[0] && saidas[0].id) || [];
    if (a[0]) console.log('  exemplo de passagem:', JSON.stringify(a.find((p) => p.trip_id) || a[0]));
  }
}

setTimeout(() => {}, 0);
process.on('beforeExit', (() => {
  let feito = false;
  return () => {
    if (!feito) {
      feito = true;
      diagnostico();
    }
  };
})());
