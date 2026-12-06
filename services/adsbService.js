const fs = require('fs');
const path = require('path');
const enrichmentService = require('./enrichmentService');
const {
  AIRPORTS,
  AIRLINE_ICAO_MAP,
  AIRCRAFT_ICAO_MAP,
  getDistanceKm,
  formatDuration,
  estimateBlockDurationMinutes
} = require('./airports');

const CACHE_DIR = path.join(__dirname, '..', 'data', 'cache');
const ROUTE_CACHE_FILE = path.join(CACHE_DIR, 'route-cache.json');
const AIRCRAFT_CACHE_FILE = path.join(CACHE_DIR, 'aircraft-cache.json');

const ROUTE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours for resolved routes
const ROUTE_MISS_TTL_MS = 45 * 60 * 1000; // 45 mins for unknown callsigns
const AIRCRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days for airframe registry

// 6 strategic 250 NM centers covering Indian subcontinent airspace
const ADSB_HUB_CENTERS = [
  { name: 'DEL', lat: 28.5562, lon: 77.1000 },
  { name: 'BOM', lat: 19.0896, lon: 72.8656 },
  { name: 'BLR', lat: 13.1986, lon: 77.7066 },
  { name: 'HYD', lat: 17.2403, lon: 78.4294 },
  { name: 'CCU', lat: 22.6547, lon: 88.4467 },
  { name: 'MAA', lat: 12.9941, lon: 80.1709 }
];

class AdsbService {
  constructor() {
    this.routeCache = new Map();
    this.aircraftCache = new Map();
    this.inFlightRouteLookups = new Set();
    this.inFlightAircraftLookups = new Set();

    this.liveFlightsMap = new Map();
    this.trailHistory = new Map(); // icao24 -> [{ lat, lon, alt }]
    this.lastPollSuccessAt = null;
    this.lastPollError = null;
    this.activeFeedName = 'Initializing';
    this.isPolling = false;
    this.pollCount = 0;

    this.ensureCacheDir();
    this.loadCachesFromDisk();
  }

  ensureCacheDir() {
    try {
      if (!fs.existsSync(CACHE_DIR)) {
        fs.mkdirSync(CACHE_DIR, { recursive: true });
      }
    } catch (e) {
      // Non-fatal in read-only environments
    }
  }

  loadCachesFromDisk() {
    try {
      if (fs.existsSync(ROUTE_CACHE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(ROUTE_CACHE_FILE, 'utf8'));
        const now = Date.now();
        Object.entries(parsed).forEach(([k, v]) => {
          const ttl = v.found ? ROUTE_TTL_MS : ROUTE_MISS_TTL_MS;
          if (now - (v.cachedAt || 0) < ttl) {
            this.routeCache.set(k, v);
          }
        });
      }
    } catch (e) {}

    try {
      if (fs.existsSync(AIRCRAFT_CACHE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(AIRCRAFT_CACHE_FILE, 'utf8'));
        const now = Date.now();
        Object.entries(parsed).forEach(([k, v]) => {
          if (now - (v.cachedAt || 0) < AIRCRAFT_TTL_MS) {
            this.aircraftCache.set(k, v);
          }
        });
      }
    } catch (e) {}
  }

  persistCachesToDisk() {
    try {
      this.ensureCacheDir();
      const routeObj = {};
      this.routeCache.forEach((v, k) => { routeObj[k] = v; });
      fs.writeFileSync(ROUTE_CACHE_FILE, JSON.stringify(routeObj));

      const acObj = {};
      this.aircraftCache.forEach((v, k) => { acObj[k] = v; });
      fs.writeFileSync(AIRCRAFT_CACHE_FILE, JSON.stringify(acObj));
    } catch (e) {
      // Non-fatal
    }
  }

  decodeAirlineFromCallsign(callsign, originCountry = '') {
    const clean = (callsign || '').trim().toUpperCase();
    const prefixMatch = clean.match(/^([A-Z]{3})/);
    const prefix = prefixMatch ? prefixMatch[1] : '';
    if (prefix && AIRLINE_ICAO_MAP[prefix]) {
      return {
        ...AIRLINE_ICAO_MAP[prefix],
        icaoPrefix: prefix
      };
    }
    return {
      name: originCountry ? `${originCountry} Operator` : 'Private / Charter',
      code: prefix ? prefix.slice(0, 2) : 'PVT',
      icaoPrefix: prefix,
      country: originCountry || 'Unknown'
    };
  }

  formatCallsignDisplay(rawCallsign, airlineInfo, resolvedRoute) {
    const iata = (resolvedRoute?.callsignIata || '').trim().toUpperCase();
    // Only use IATA callsign if it contains a valid 2-char airline prefix + flight digits
    if (/^[A-Z0-9]{2}[A-Z]?\d+[A-Z]?$/.test(iata) && !/^\d+$/.test(iata)) {
      return iata;
    }
    const clean = (rawCallsign || '').trim().toUpperCase();
    const m = clean.match(/^([A-Z]{3})(\d+[A-Z]?)$/);
    if (m && AIRLINE_ICAO_MAP[m[1]]) {
      return `${AIRLINE_ICAO_MAP[m[1]].code}-${m[2]}`;
    }
    return clean || 'UNIDENTIFIED';
  }

  resolveAircraftName(typeCode, hexMeta, aircraftDesc) {
    const code = (typeCode || hexMeta?.icaoTypeCode || '').toUpperCase().trim();
    if (code && AIRCRAFT_ICAO_MAP[code]) return AIRCRAFT_ICAO_MAP[code];
    if (hexMeta?.type) return hexMeta.type;
    if (aircraftDesc) return aircraftDesc;
    if (code) return `Aircraft (${code})`;
    return 'Aircraft Type Pending';
  }

  bearingDegrees(lat1, lon1, lat2, lon2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
    const x =
      Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
      Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  }

  isRouteConsistentWithTrack(route, tr) {
    if (!route || !tr || tr.onGround || tr.altitude < 6000 || tr.speed < 160) return true;
    const distToOrig = getDistanceKm(tr.lat, tr.lon, route.origin.lat, route.origin.lon);
    const distToDest = getDistanceKm(tr.lat, tr.lon, route.destination.lat, route.destination.lon);
    if (distToOrig < 45 || distToDest < 45) return true; // Terminal/holding vectors

    const brgToDest = this.bearingDegrees(tr.lat, tr.lon, route.destination.lat, route.destination.lon);
    const brgToOrig = this.bearingDegrees(tr.lat, tr.lon, route.origin.lat, route.origin.lon);
    const diffDest = Math.abs(((tr.heading - brgToDest + 540) % 360) - 180);
    const diffOrig = Math.abs(((tr.heading - brgToOrig + 540) % 360) - 180);

    // Reject stale/reversed return-leg ADSBDB records where the aircraft is visibly flying away from destination
    if (diffDest > 110 && diffOrig < 60) {
      return false;
    }
    return true;
  }

  async lookupCallsignRoute(callsign) {
    const cs = (callsign || '').trim().toUpperCase();
    if (!cs || cs.length < 4 || !/^[A-Z]{3}/.test(cs)) return null;

    const cached = this.routeCache.get(cs);
    if (cached) {
      const ttl = cached.found ? ROUTE_TTL_MS : ROUTE_MISS_TTL_MS;
      if (Date.now() - cached.cachedAt < ttl) {
        return cached.found ? cached : null;
      }
    }

    if (this.inFlightRouteLookups.has(cs)) return null;
    this.inFlightRouteLookups.add(cs);

    try {
      const res = await fetch(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cs)}`, {
        signal: AbortSignal.timeout(4500)
      });

      if (!res.ok) {
        this.routeCache.set(cs, { found: false, cachedAt: Date.now() });
        return null;
      }

      const data = await res.json();
      const fr = data?.response?.flightroute;
      if (
        fr &&
        fr.origin?.iata_code &&
        fr.destination?.iata_code &&
        fr.origin.latitude != null &&
        fr.origin.longitude != null &&
        fr.destination.latitude != null &&
        fr.destination.longitude != null
      ) {
        const entry = {
          found: true,
          cachedAt: Date.now(),
          callsignIcao: fr.callsign_icao || cs,
          callsignIata: fr.callsign_iata || null,
          airlineName: fr.airline?.name || null,
          airlineIata: fr.airline?.iata || null,
          origin: {
            code: fr.origin.iata_code,
            icao: fr.origin.icao_code,
            name: fr.origin.name,
            city: fr.origin.municipality || fr.origin.iata_code,
            country: fr.origin.country_name || '',
            lat: Number(fr.origin.latitude),
            lon: Number(fr.origin.longitude)
          },
          destination: {
            code: fr.destination.iata_code,
            icao: fr.destination.icao_code,
            name: fr.destination.name,
            city: fr.destination.municipality || fr.destination.iata_code,
            country: fr.destination.country_name || '',
            lat: Number(fr.destination.latitude),
            lon: Number(fr.destination.longitude)
          },
          routeSource: 'ADSBDB Verified Flight Plan'
        };
        this.routeCache.set(cs, entry);
        return entry;
      }

      this.routeCache.set(cs, { found: false, cachedAt: Date.now() });
      return null;
    } catch (e) {
      return null;
    } finally {
      this.inFlightRouteLookups.delete(cs);
    }
  }

  async lookupAircraftHex(icao24) {
    const hex = (icao24 || '').trim().toLowerCase();
    if (!hex) return null;

    const cached = this.aircraftCache.get(hex);
    if (cached && Date.now() - cached.cachedAt < AIRCRAFT_TTL_MS) {
      return cached.found ? cached : null;
    }

    if (this.inFlightAircraftLookups.has(hex)) return null;
    this.inFlightAircraftLookups.add(hex);

    try {
      const res = await fetch(`https://hexdb.io/api/v1/aircraft/${encodeURIComponent(hex)}`, {
        signal: AbortSignal.timeout(4000)
      });
      if (!res.ok) {
        this.aircraftCache.set(hex, { found: false, cachedAt: Date.now() });
        return null;
      }
      const d = await res.json();
      const entry = {
        found: true,
        cachedAt: Date.now(),
        registration: d.Registration || null,
        manufacturer: d.Manufacturer || null,
        icaoTypeCode: d.ICAOTypeCode || null,
        type: d.Type || null,
        owner: d.RegisteredOwners || null
      };
      this.aircraftCache.set(hex, entry);
      return entry;
    } catch (e) {
      return null;
    } finally {
      this.inFlightAircraftLookups.delete(hex);
    }
  }

  async fetchFromAdsbFi() {
    const rawMap = new Map();
    let okCount = 0;

    // Sequential 1.1s hub sweep stays safely within the 1 req/sec public limit
    for (const center of ADSB_HUB_CENTERS) {
      try {
        const url = `https://opendata.adsb.fi/api/v2/lat/${center.lat}/lon/${center.lon}/dist/250`;
        const res = await fetch(url, {
          headers: { 'User-Agent': 'AeroTrack/2.0' },
          signal: AbortSignal.timeout(6500)
        });
        if (res.ok) {
          const data = await res.json();
          const list = Array.isArray(data?.aircraft) ? data.aircraft : (Array.isArray(data?.ac) ? data.ac : []);
          okCount++;
          list.forEach((ac) => {
            if (ac.hex && ac.lat != null && ac.lon != null) {
              rawMap.set(ac.hex.toLowerCase(), ac);
            }
          });
        }
      } catch (e) {
        // Continue remaining hub sweeps
      }
      await new Promise((r) => setTimeout(r, 1100));
    }

    if (okCount === 0) {
      throw new Error('All adsb.fi hub sweeps failed');
    }

    return Array.from(rawMap.values()).map((ac) => this.normalizeV2Track(ac, 'ADSB.fi Live 1090MHz ADS-B'));
  }

  normalizeV2Track(ac, sourceLabel) {
    const altBaro = ac.alt_baro === 'ground' ? 0 : Number(ac.alt_baro ?? ac.alt_geom ?? 0);
    const onGround = ac.alt_baro === 'ground' || (altBaro === 0 && (ac.gs || 0) < 40);
    return {
      icao24: ac.hex.toLowerCase(),
      rawCallsign: (ac.flight || '').trim().toUpperCase(),
      registration: ac.r ? ac.r.trim().toUpperCase() : null,
      typeCode: ac.t ? ac.t.trim().toUpperCase() : null,
      aircraftDesc: ac.desc ? String(ac.desc).trim() : null,
      lat: Number(ac.lat),
      lon: Number(ac.lon),
      altitude: Math.max(0, Math.round(altBaro)),
      speed: Math.max(0, Math.round(Number(ac.gs || 0))),
      heading: Math.round(Number(ac.track ?? ac.true_heading ?? ac.mag_heading ?? 0)) % 360,
      verticalRate: Math.round(Number(ac.baro_rate ?? ac.geom_rate ?? 0)),
      squawk: ac.squawk ? String(ac.squawk) : null,
      mach: ac.mach != null ? Number(ac.mach) : null,
      onGround,
      originCountry: ac.r && ac.r.startsWith('VT-') ? 'India' : null,
      source: sourceLabel,
      seenSec: Number(ac.seen ?? 0)
    };
  }

  async fetchFromAdsbLol() {
    const rawMap = new Map();
    let okCount = 0;

    // Sequential 1.1s spacing avoids HTTP 429 burst rate limits
    for (const center of ADSB_HUB_CENTERS) {
      try {
        const url = `https://api.adsb.lol/v2/point/${center.lat}/${center.lon}/250`;
        const res = await fetch(url, {
          headers: { 'User-Agent': 'AeroTrack/2.0' },
          signal: AbortSignal.timeout(6500)
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.ac)) {
            okCount++;
            data.ac.forEach((ac) => {
              if (ac.hex && ac.lat != null && ac.lon != null) {
                rawMap.set(ac.hex.toLowerCase(), ac);
              }
            });
          }
        }
      } catch (e) {}
      await new Promise((r) => setTimeout(r, 1100));
    }

    if (okCount === 0) {
      throw new Error('All adsb.lol hub sweeps failed');
    }

    return Array.from(rawMap.values()).map((ac) => this.normalizeV2Track(ac, 'ADSB.lol Live 1090MHz ADS-B'));
  }

  async fetchFromOpenSky() {
    const url = 'https://opensky-network.org/api/states/all?lamin=7.5&lomin=68.0&lamax=35.5&lomax=96.0';
    const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) throw new Error(`OpenSky HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data?.states)) return [];

    return data.states
      .filter((s) => s[0] && s[5] != null && s[6] != null)
      .map((s) => ({
        icao24: String(s[0]).toLowerCase(),
        rawCallsign: String(s[1] || '').trim().toUpperCase(),
        registration: null,
        typeCode: null,
        lat: Number(s[6]),
        lon: Number(s[5]),
        altitude: Math.max(0, Math.round((s[7] || 0) * 3.28084)),
        speed: Math.max(0, Math.round((s[9] || 0) * 1.94384)),
        heading: Math.round(s[10] || 0) % 360,
        verticalRate: Math.round((s[11] || 0) * 196.85),
        squawk: s[14] ? String(s[14]) : null,
        mach: null,
        onGround: Boolean(s[8]),
        originCountry: s[2] || null,
        source: 'OpenSky Network Live ADS-B',
        seenSec: 0
      }));
  }

  formatIstTime(dateObj) {
    return dateObj.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    }).toUpperCase();
  }

  formatHhMm(totalMinutes) {
    const mins = Math.max(0, Math.round(totalMinutes));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  computePreciseLiveTimings(origin, destination, lat, lon, speedKnots, altitudeFt, onGround) {
    const totalKm = Math.max(1, Math.round(getDistanceKm(origin.lat, origin.lon, destination.lat, destination.lon)));
    const remainingKm = Math.max(0, Math.round(getDistanceKm(lat, lon, destination.lat, destination.lon)));
    const flownKm = Math.max(0, Math.min(totalKm, Math.round(getDistanceKm(origin.lat, origin.lon, lat, lon))));
    const progress = Math.max(0.01, Math.min(0.99, Math.round((flownKm / (flownKm + remainingKm || 1)) * 100) / 100));

    if (onGround) {
      return {
        totalKm,
        flownKm,
        remainingKm,
        progress: remainingKm < 25 ? 1 : 0,
        elapsedMinutes: 0,
        remainingMinutes: null,
        elapsedStr: '00:00',
        remainingStr: null,
        estimatedAirborneIst: null,
        estimatedArrivalIst: null
      };
    }

    // Physical speed in km/h (with climb/descent average factor for already-flown leg and approach buffer for remaining)
    const gsKmh = Math.max((speedKnots || 420) * 1.852, 380);
    const effectiveCruiseKmh = Math.max(gsKmh, 720);
    const climbBufferMin = flownKm > 40 ? 6 : 2;
    const approachBufferMin = remainingKm > 50 && altitudeFt > 12000 ? 9 : 2;

    const elapsedMinutes = Math.max(1, Math.round((flownKm / effectiveCruiseKmh) * 60 + climbBufferMin));
    const remainingMinutes = Math.max(1, Math.round((remainingKm / gsKmh) * 60 + approachBufferMin));

    const nowMs = Date.now();
    const depDate = new Date(nowMs - elapsedMinutes * 60000);
    const arrDate = new Date(nowMs + remainingMinutes * 60000);

    return {
      totalKm,
      flownKm,
      remainingKm,
      progress,
      elapsedMinutes,
      remainingMinutes,
      elapsedStr: this.formatHhMm(elapsedMinutes),
      remainingStr: this.formatHhMm(remainingMinutes),
      estimatedAirborneIst: this.formatIstTime(depDate),
      estimatedArrivalIst: this.formatIstTime(arrDate)
    };
  }

  deriveFlightStatus(onGround, altitude, verticalRate, speed) {
    if (onGround) return 'On Ground';
    if (altitude < 5000 && verticalRate < -250) return 'Final Approach';
    if (altitude < 8000 && verticalRate > 300) return 'Climbing';
    if (verticalRate < -350) return 'Descending';
    if (verticalRate > 350) return 'Climbing';
    if (altitude >= 24000) return 'Cruising';
    if (speed > 60) return 'In Flight';
    return 'Taxiing';
  }

  async pollLiveAirspace() {
    if (this.isPolling) return;
    this.isPolling = true;
    this.pollCount++;

    try {
      let rawTracks = [];
      let usedFeed = 'ADSB.fi';

      try {
        rawTracks = await this.fetchFromAdsbFi();
      } catch (fiErr) {
        try {
          usedFeed = 'ADSB.lol';
          rawTracks = await this.fetchFromAdsbLol();
        } catch (adsbErr) {
          usedFeed = 'OpenSky Network';
          rawTracks = await this.fetchFromOpenSky();
        }
      }

      // Supplement with OpenSky occasionally (every 8th poll ~3.5 mins) for northern/eastern edge coverage without triggering 429
      if (usedFeed !== 'OpenSky Network' && this.pollCount % 8 === 2) {
        try {
          const osTracks = await this.fetchFromOpenSky();
          const existingHex = new Set(rawTracks.map((t) => t.icao24));
          osTracks.forEach((t) => {
            if (!existingHex.has(t.icao24)) rawTracks.push(t);
          });
        } catch (e) {
          // OpenSky supplement is optional
        }
      }

      // Identify unresolved commercial callsigns & missing airframe metadata (bounded concurrency per poll)
      const unresolvedRoutes = [];
      const unresolvedHex = [];

      for (const tr of rawTracks) {
        if (tr.rawCallsign && /^[A-Z]{3}/.test(tr.rawCallsign) && !this.routeCache.has(tr.rawCallsign)) {
          unresolvedRoutes.push(tr.rawCallsign);
        }
        if ((!tr.registration || !tr.typeCode) && !this.aircraftCache.has(tr.icao24)) {
          unresolvedHex.push(tr.icao24);
        }
      }

      // Resolve up to 45 new callsigns on first poll, 20 on subsequent cycles
      const maxRouteBatch = this.pollCount === 1 ? 45 : 20;
      const routeBatch = [...new Set(unresolvedRoutes)].slice(0, maxRouteBatch);
      const hexBatch = [...new Set(unresolvedHex)].slice(0, 10);

      await Promise.all([
        ...routeBatch.map((cs) => this.lookupCallsignRoute(cs)),
        ...hexBatch.map((hex) => this.lookupAircraftHex(hex))
      ]);

      if (routeBatch.length > 0 || hexBatch.length > 0) {
        this.persistCachesToDisk();
      }

      // Refresh Indian airport METAR weather quietly in background (100% free API)
      enrichmentService.refreshIndianHubWeather();

      const nextMap = new Map();
      const now = Date.now();

      for (const tr of rawTracks) {
        const id = `live-${tr.icao24}`;
        const cachedRoute = tr.rawCallsign ? this.routeCache.get(tr.rawCallsign) : null;
        const route = cachedRoute?.found && this.isRouteConsistentWithTrack(cachedRoute, tr) ? cachedRoute : null;
        const cachedHex = this.aircraftCache.get(tr.icao24);
        const hexMeta = cachedHex?.found ? cachedHex : null;

        const airlineInfo = this.decodeAirlineFromCallsign(tr.rawCallsign, tr.originCountry);
        const airlineName = route?.airlineName || hexMeta?.owner || airlineInfo.name;
        const airlineCode = route?.airlineIata || airlineInfo.code;
        const flightNumber = this.formatCallsignDisplay(tr.rawCallsign, airlineInfo, route);
        const registration = tr.registration || hexMeta?.registration || null;
        const aircraft = this.resolveAircraftName(tr.typeCode, hexMeta, tr.aircraftDesc);
        const status = this.deriveFlightStatus(tr.onGround, tr.altitude, tr.verticalRate, tr.speed);

        // Append live breadcrumb trail point if moved
        const trail = this.trailHistory.get(tr.icao24) || [];
        const lastPt = trail[trail.length - 1];
        if (!lastPt || Math.abs(lastPt.lat - tr.lat) > 0.002 || Math.abs(lastPt.lon - tr.lon) > 0.002) {
          trail.push({ lat: tr.lat, lon: tr.lon, alt: tr.altitude });
          if (trail.length > 50) trail.shift();
          this.trailHistory.set(tr.icao24, trail);
        }

        let origin = null;
        let destination = null;
        let routeVerified = false;
        let progress = null;
        let distanceKm = null;
        let distanceFlownKm = null;
        let distanceRemainingKm = null;
        let estimatedBlockDuration = null;
        let timing = null;
        let flightType = 'unclassified';

        if (route) {
          origin = route.origin;
          destination = route.destination;
          routeVerified = true;
          timing = this.computePreciseLiveTimings(
            origin,
            destination,
            tr.lat,
            tr.lon,
            tr.speed,
            tr.altitude,
            tr.onGround
          );
          distanceKm = timing.totalKm;
          distanceFlownKm = timing.flownKm;
          distanceRemainingKm = timing.remainingKm;
          progress = timing.progress;
          const mins = estimateBlockDurationMinutes(origin, destination);
          estimatedBlockDuration = mins ? formatDuration(mins) : null;
          flightType =
            origin.country === 'India' && destination.country === 'India'
              ? 'domestic'
              : 'international';
        } else {
          const isIndianCarrier = ['IGO', 'AIC', 'AXB', 'AKJ', 'SEJ', 'LLR', 'VTI'].includes(airlineInfo.icaoPrefix);
          flightType = isIndianCarrier ? 'domestic' : 'international';
        }

        const fr24Callsign = (route?.callsignIata || tr.rawCallsign || '').replace(/[^A-Z0-9]/gi, '');
        const cachedPhoto = this.photoCacheLookup(registration, tr.icao24);

        nextMap.set(id, {
          id,
          _id: id,
          icao24: tr.icao24,
          callsign: tr.rawCallsign || null,
          flightNumber,
          airline: airlineName,
          airlineCode,
          originCountry: tr.originCountry || airlineInfo.country || 'Unknown',
          flightType,
          registration,
          aircraftTypeCode: tr.typeCode || hexMeta?.icaoTypeCode || null,
          aircraft,
          photo: cachedPhoto,
          origin,
          destination,
          routeVerified,
          routeSource: route ? route.routeSource : null,
          currentLat: tr.lat,
          currentLon: tr.lon,
          altitude: tr.altitude,
          speed: tr.speed,
          heading: tr.heading,
          verticalRate: tr.verticalRate,
          squawk: tr.squawk,
          mach: tr.mach,
          status,
          progress,
          distanceKm,
          distanceFlownKm,
          distanceRemainingKm,
          estimatedBlockDuration,
          elapsedStr: timing?.elapsedStr || null,
          remainingStr: timing?.remainingStr || null,
          departureTime: timing?.estimatedAirborneIst || null,
          arrivalTime: timing?.estimatedArrivalIst || null,
          trail,
          source: route ? `${tr.source} + ADSBDB` : tr.source,
          isGenuineLiveData: true,
          lastUpdatedAt: now - (tr.seenSec || 0) * 1000,
          verifyLinks: {
            flightradar24: fr24Callsign ? `https://www.flightradar24.com/${fr24Callsign}` : `https://www.flightradar24.com`,
            flightaware: tr.rawCallsign ? `https://www.flightaware.com/live/flight/${tr.rawCallsign}` : null
          }
        });
      }

      if (nextMap.size > 0) {
        this.liveFlightsMap = nextMap;
        this.lastPollSuccessAt = new Date();
        this.lastPollError = null;
        this.activeFeedName = usedFeed;
        const verifiedCount = Array.from(nextMap.values()).filter((f) => f.routeVerified).length;
        console.log(
          `📡 [${usedFeed}] ${nextMap.size} genuine live ADS-B aircraft (${verifiedCount} verified routes via ADSBDB).`
        );
      }
    } catch (err) {
      this.lastPollError = err.message;
      console.warn(`⚠️ [ADS-B Poll] ${err.message}`);
    } finally {
      this.isPolling = false;
    }
  }

  deadReckonStep() {
    // Only advance positions smoothly if data is fresh (< 45s old) so offline planes never drift indefinitely
    if (!this.lastPollSuccessAt || Date.now() - this.lastPollSuccessAt.getTime() > 45000) {
      return;
    }

    const dtHours = 2.5 / 3600;
    this.liveFlightsMap.forEach((flight) => {
      if (flight.status === 'On Ground' || !flight.speed || flight.speed < 40) return;
      const distanceNm = flight.speed * dtHours;
      const headingRad = ((flight.heading || 0) * Math.PI) / 180;
      const dLat = (distanceNm * Math.cos(headingRad)) / 60;
      const cosLat = Math.cos((flight.currentLat * Math.PI) / 180) || 1;
      const dLon = (distanceNm * Math.sin(headingRad)) / (60 * cosLat);

      flight.currentLat = Math.round((flight.currentLat + dLat) * 10000) / 10000;
      flight.currentLon = Math.round((flight.currentLon + dLon) * 10000) / 10000;
    });
  }

  photoCacheLookup(registration, icao24) {
    const key = (registration || icao24 || '').toUpperCase().trim();
    const cached = enrichmentService.photoCache.get(key);
    return cached?.photo || null;
  }

  async enrichSelectedFlight(flight) {
    if (!flight) return flight;
    const [photo, origWeather, destWeather] = await Promise.all([
      enrichmentService.getAircraftPhoto(flight.registration, flight.icao24),
      flight.origin?.icao ? enrichmentService.getWeatherForIcao(flight.origin.icao) : null,
      flight.destination?.icao ? enrichmentService.getWeatherForIcao(flight.destination.icao) : null
    ]);
    return {
      ...flight,
      photo: photo || flight.photo || null,
      originWeather: origWeather,
      destinationWeather: destWeather
    };
  }

  getFlights() {
    return Array.from(this.liveFlightsMap.values());
  }

  getHealth() {
    const flights = this.getFlights();
    return {
      feedName: this.activeFeedName,
      connected: Boolean(this.lastPollSuccessAt && !this.lastPollError),
      lastSync: this.lastPollSuccessAt ? this.lastPollSuccessAt.toISOString() : null,
      lastError: this.lastPollError,
      totalAircraft: flights.length,
      verifiedRoutes: flights.filter((f) => f.routeVerified).length,
      routeCacheSize: this.routeCache.size,
      aircraftCacheSize: this.aircraftCache.size
    };
  }
}

module.exports = new AdsbService();
