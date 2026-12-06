// Real-Time Public Google Flights Parser (100% Free, Zero API Keys, Safe JSON.parse on ds:1)
// Extracts exact flight numbers, airlines, aircraft models, legroom, layovers, CO2e, INR prices & 60-day history

const CACHE_TTL_MS = 3 * 60 * 1000;

const AIRLINE_NAME_TO_CODE = {
  'IndiGo': '6E',
  'Air India': 'AI',
  'Air India Express': 'IX',
  'Akasa Air': 'QP',
  'SpiceJet': 'SG',
  'Alliance Air': '9I',
  'Emirates': 'EK',
  'Etihad': 'EY',
  'Etihad Airways': 'EY',
  'Qatar Airways': 'QR',
  'flydubai': 'FZ',
  'Air Arabia': 'G9',
  'Oman Air': 'WY',
  'Gulf Air': 'GF',
  'Saudia': 'SV',
  'Singapore Airlines': 'SQ',
  'Thai Airways': 'TG',
  'Malaysia Airlines': 'MH',
  'British Airways': 'BA',
  'Virgin Atlantic': 'VS',
  'Lufthansa': 'LH',
  'Air France': 'AF',
  'KLM': 'KL',
  'SWISS': 'LX'
};

class GoogleFlightsService {
  constructor() {
    this.cache = new Map();
    this.stripCache = new Map();
    this.curveCache = new Map();
  }

  getIstTodayIso() {
    const now = new Date();
    const ist = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    return `${ist.getFullYear()}-${String(ist.getMonth() + 1).padStart(2, '0')}-${String(ist.getDate()).padStart(2, '0')}`;
  }

  addDaysIso(isoDate, deltaDays) {
    const d = new Date(`${isoDate}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + deltaDays);
    return d.toISOString().slice(0, 10);
  }

  buildQueryString({ origin, destination, departDate, returnDate, tripType, adults = 1, cabin = 'economy', nonstopOnly = false }) {
    const orig = origin.toUpperCase();
    const dest = destination.toUpperCase();
    const nsPhrase = nonstopOnly ? ' nonstop' : '';
    const clsPhrase = cabin === 'business' ? ' in business class' : '';
    const paxPhrase = adults > 1 ? ` for ${adults} adults` : '';

    if (tripType === 'round' && returnDate) {
      return `Round trip flights from ${orig} to ${dest} departing ${departDate} returning ${returnDate}${nsPhrase}${clsPhrase}${paxPhrase}`;
    }
    return `Flights from ${orig} to ${dest} on ${departDate} one way${nsPhrase}${clsPhrase}${paxPhrase}`;
  }

  formatTime12h(hour, minute = 0) {
    const h24 = Number(hour ?? 0);
    const m = Number(minute ?? 0);
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 || 12;
    return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
  }

  formatDateArray(arr) {
    if (!Array.isArray(arr) || arr.length < 3) return '';
    const d = new Date(arr[0], arr[1] - 1, arr[2]);
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  }

  extractDs1Json(html) {
    const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    const ds1 = scripts.find((s) => s.includes("key: 'ds:1'") && s.includes('data:'));
    if (!ds1) return null;

    const dataIdx = ds1.indexOf('data:');
    const sideIdx = ds1.lastIndexOf(', sideChannel:');
    if (dataIdx === -1 || sideIdx === -1) return null;

    const jsonText = ds1.slice(dataIdx + 5, sideIdx).trim();
    try {
      return JSON.parse(jsonText);
    } catch (e) {
      return null;
    }
  }

  parseDs1FlightEntry(entry, idx, originCode, destCode, isRoundTrip) {
    const info = entry?.[0];
    if (!Array.isArray(info)) return null;

    const legs = Array.isArray(info[2]) ? info[2] : [];
    if (legs.length === 0) return null;

    const firstLeg = legs[0];
    const lastLeg = legs[legs.length - 1];

    const airlineNames = Array.isArray(info[1]) ? info[1].filter(Boolean) : [];
    const airline = airlineNames.join(' & ') || firstLeg[22]?.[3] || 'Airline';
    const primaryAirline = airlineNames[0] || airline;

    const flightNumbers = legs
      .map((l) => {
        const code = l[22]?.[0];
        const num = l[22]?.[1];
        return code && num ? `${code}-${num}` : null;
      })
      .filter(Boolean);

    const airlineCode = info[0] || firstLeg[22]?.[0] || AIRLINE_NAME_TO_CODE[primaryAirline] || primaryAirline.slice(0, 2).toUpperCase();
    const flightNumber = flightNumbers.join(' + ') || `${airlineCode} Scheduled`;

    const depTimeArr = info[5] || firstLeg[8] || [0, 0];
    const arrTimeArr = info[8] || lastLeg[10] || [0, 0];
    const depDateArr = info[4] || firstLeg[20];
    const arrDateArr = info[7] || lastLeg[21];

    const departureTime = this.formatTime12h(depTimeArr[0], depTimeArr[1] ?? 0);
    const arrivalTime = this.formatTime12h(arrTimeArr[0], arrTimeArr[1] ?? 0);
    const departureMinutes = (Number(depTimeArr[0] || 0) * 60) + Number(depTimeArr[1] ?? 0);

    const depDayLabel = this.formatDateArray(depDateArr);
    const arrDayLabel = this.formatDateArray(arrDateArr);
    const nextDayArrival = Boolean(depDateArr && arrDateArr && JSON.stringify(depDateArr) !== JSON.stringify(arrDateArr));

    const durationMinutes = Number(info[9] || 0);
    const duration = durationMinutes
      ? `${Math.floor(durationMinutes / 60)}h ${String(durationMinutes % 60).padStart(2, '0')}m`
      : '—';

    const stops = Math.max(0, legs.length - 1);
    const layoverObjs = Array.isArray(info[13]) ? info[13] : [];
    const layovers = layoverObjs.map((lay) => {
      const mins = Number(lay[0] || 0);
      const lDur = mins ? `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m` : '';
      const apCode = lay[1] || '';
      const city = lay[5] || lay[4] || apCode;
      return `${lDur} at ${city} (${apCode})`.trim();
    });

    const stopDetails = stops === 0 ? 'Nonstop' : (layovers.length ? `${stops} stop • ${layovers.join(', ')}` : `${stops} stop`);

    const priceRaw = entry?.[1]?.[0]?.[1];
    const priceInr = priceRaw != null ? Number(priceRaw) : null;

    const co2Grams = info[22]?.[7] || firstLeg[31];
    const co2Kg = co2Grams ? Math.round(Number(co2Grams) / 1000) : null;

    const aircraftList = [...new Set(legs.map((l) => l[17]).filter(Boolean))];
    const aircraft = aircraftList.join(' / ') || 'Commercial Jet';
    const seatPitch = firstLeg[30] || firstLeg[14] || null;

    const logoCode = airlineNames.length > 1 ? 'multi' : airlineCode;
    const airlineLogo = logoCode ? `https://www.gstatic.com/flights/airline_logos/70px/${logoCode}.png` : null;

    return {
      id: `gf-${originCode}-${destCode}-${flightNumber.replace(/\s+/g, '')}-${departureMinutes}`,
      flightNumber,
      airline,
      airlineCode,
      airlineLogo,
      aircraft,
      seatPitch,
      origin: { code: firstLeg[3] || originCode, name: firstLeg[4] || `${originCode} Airport` },
      destination: { code: lastLeg[6] || destCode, name: lastLeg[5] || `${destCode} Airport` },
      departureTime,
      depDayLabel,
      arrivalTime,
      arrDayLabel,
      nextDayArrival,
      departureMinutes,
      duration,
      durationMinutes,
      stops,
      stopDetails,
      layovers,
      co2Kg,
      priceInr,
      isRoundTripTotal: isRoundTrip,
      source: 'Google Flights Live',
      isLiveRealData: true
    };
  }

  async fetchSingleQuery(params) {
    const queryStr = this.buildQueryString(params);
    const cached = this.cache.get(queryStr);
    if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
      return cached.result;
    }

    const url = `https://www.google.com/travel/flights?q=${encodeURIComponent(queryStr)}&curr=INR&hl=en&gl=in`;
    let d = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept-Language': 'en-IN,en;q=0.9'
        },
        signal: AbortSignal.timeout(12000)
      });

      if (!res.ok) {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        throw new Error(`Google Flights HTTP ${res.status}`);
      }

      const html = await res.text();
      d = this.extractDs1Json(html);
      if (d) break;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 250));
    }

    if (!d) {
      return { flights: [], priceInsights: null, allRouteAirlines: [] };
    }

    const isRoundTrip = params.tripType === 'round' && Boolean(params.returnDate);
    const entries = [...(d[2]?.[0] || []), ...(d[3]?.[0] || [])];
    const flights = entries
      .map((entry, idx) => this.parseDs1FlightEntry(entry, idx, params.origin, params.destination, isRoundTrip))
      .filter(Boolean);

    // Real 60-day history & typical range from data[5] when available
    const pi = Array.isArray(d[5]) ? d[5] : null;
    const priceInsights = pi
      ? {
          priceLevel: pi[0],
          currentLowest: pi[1]?.[1] || null,
          typicalLow: pi[4]?.[1] || null,
          typicalHigh: pi[5]?.[1] || null,
          historySeries: Array.isArray(pi[10])
            ? pi[10].map(([ts, price]) => ({ timestampMs: ts, price }))
            : []
        }
      : null;

    // Complete list of airlines operating on this route from data[7][1][1]
    const allRouteAirlines = Array.isArray(d[7]?.[1]?.[1])
      ? d[7][1][1].map(([code, name]) => ({ code, name }))
      : [];

    const result = { flights, priceInsights, allRouteAirlines };
    if (flights.length > 0) {
      this.cache.set(queryStr, { cachedAt: Date.now(), result });
    }
    return result;
  }

  async fetchFlightsWithMetadata(params) {
    // Query main (all stops) AND nonstop-specific in parallel to avoid truncating nonstop carriers
    const [mainRes, nonstopRes] = await Promise.all([
      this.fetchSingleQuery({ ...params, nonstopOnly: false }),
      this.fetchSingleQuery({ ...params, nonstopOnly: true }).catch(() => ({ flights: [] }))
    ]);

    const strictNonstop = (nonstopRes.flights || []).filter((f) => f.stops === 0);
    const mergedMap = new Map();
    [...mainRes.flights, ...strictNonstop].forEach((f) => {
      const key = `${f.flightNumber}|${f.departureMinutes}|${f.stops}`;
      const existing = mergedMap.get(key);
      // Prefer entry with a concrete INR price
      if (!existing || (existing.priceInr == null && f.priceInr != null)) {
        mergedMap.set(key, f);
      }
    });

    return {
      flights: Array.from(mergedMap.values()),
      priceInsights: mainRes.priceInsights,
      allRouteAirlines: mainRes.allRouteAirlines
    };
  }

  async fetchFlights(params) {
    const res = await this.fetchSingleQuery(params);
    return res.flights;
  }

  async fetchSevenDayMinPrices({ origin, destination, startDateIso, departDate, tripType, returnDate, adults = 1, cabin = 'economy' }) {
    let tripLenDays = 1;
    const anchorDepart = departDate || startDateIso;
    if (tripType === 'round' && returnDate && anchorDepart) {
      const diff = Math.round((Date.parse(`${returnDate}T00:00:00Z`) - Date.parse(`${anchorDepart}T00:00:00Z`)) / 86400000);
      if (diff >= 1) tripLenDays = diff;
    }

    const cacheKey = `${origin}-${destination}-${startDateIso}-${tripType}-${tripLenDays}-${adults}-${cabin}`;
    const cached = this.stripCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
      return cached.days;
    }

    const offsets = [0, 1, 2, 3, 4, 5, 6];
    const days = [];

    for (let i = 0; i < offsets.length; i += 2) {
      const chunk = offsets.slice(i, i + 2);
      const chunkRes = await Promise.all(
        chunk.map(async (offset) => {
          const isoDate = this.addDaysIso(startDateIso, offset);
          const retIso = tripType === 'round' ? this.addDaysIso(isoDate, tripLenDays) : '';
          const dUtc = new Date(`${isoDate}T00:00:00Z`);

          let lowestInr = null;
          let nonstopLowestInr = null;
          try {
            const res = await this.fetchSingleQuery({
              origin,
              destination,
              departDate: isoDate,
              returnDate: retIso,
              tripType,
              adults,
              cabin
            });
            const priced = res.flights.filter((f) => f.priceInr != null).map((f) => f.priceInr);
            const nsPriced = res.flights.filter((f) => f.stops === 0 && f.priceInr != null).map((f) => f.priceInr);
            if (priced.length > 0) lowestInr = Math.min(...priced);
            if (nsPriced.length > 0) nonstopLowestInr = Math.min(...nsPriced);
          } catch (e) {}

          return {
            isoDate,
            returnIsoDate: retIso || null,
            dayLabel: dUtc.toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }),
            minPriceInr: lowestInr,
            nonstopMinPriceInr: nonstopLowestInr
          };
        })
      );
      days.push(...chunkRes);
    }

    const validPrices = days.filter((d) => d.minPriceInr != null).map((d) => d.minPriceInr);
    const minOverall = validPrices.length ? Math.min(...validPrices) : null;
    const validNsPrices = days.filter((d) => d.nonstopMinPriceInr != null).map((d) => d.nonstopMinPriceInr);
    const minNsOverall = validNsPrices.length ? Math.min(...validNsPrices) : null;
    days.forEach((d) => {
      d.isCheapest = minOverall != null && d.minPriceInr === minOverall;
      d.isNonstopCheapest = minNsOverall != null && d.nonstopMinPriceInr === minNsOverall;
    });

    if (validPrices.length >= 5) {
      this.stripCache.set(cacheKey, { cachedAt: Date.now(), days });
    }
    return days;
  }

  async fetchPriceCurve({ origin, destination, cabin = 'economy', tripType = 'oneway' }) {
    const cacheKey = `curve-${origin}-${destination}-${cabin}-${tripType}`;
    const cached = this.curveCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < 20 * 60 * 1000) {
      return cached.result;
    }

    const dayOffsets = [1, 2, 3, 5, 7, 10, 14, 18, 21, 28];
    const todayIso = this.getIstTodayIso();
    let priceInsights = null;
    const points = [];

    for (let i = 0; i < dayOffsets.length; i += 2) {
      const chunk = dayOffsets.slice(i, i + 2);
      const chunkRes = await Promise.all(
        chunk.map(async (off) => {
          const iso = this.addDaysIso(todayIso, off);
          const retIso = tripType === 'round' ? this.addDaysIso(iso, 4) : '';
          const dUtc = new Date(`${iso}T00:00:00Z`);
          try {
            const res = await this.fetchSingleQuery({
              origin,
              destination,
              departDate: iso,
              returnDate: retIso,
              tripType,
              adults: 1,
              cabin
            });
            if (!priceInsights && res.priceInsights?.historySeries?.length) {
              priceInsights = res.priceInsights;
            }
            const priced = res.flights.filter((f) => f.priceInr != null).map((f) => f.priceInr);
            const nonstopPriced = res.flights.filter((f) => f.stops === 0 && f.priceInr != null).map((f) => f.priceInr);
            return {
              dayOffset: off,
              isoDate: iso,
              dateStr: dUtc.toLocaleDateString('en-IN', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
              dayOfWeek: dUtc.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' }),
              lowestPrice: priced.length ? Math.min(...priced) : null,
              nonstopLowestPrice: nonstopPriced.length ? Math.min(...nonstopPriced) : null,
              flightCount: res.flights.length
            };
          } catch (e) {
            return null;
          }
        })
      );
      points.push(...chunkRes);
    }

    const valid = points.filter((p) => p && p.lowestPrice != null);
    const result = { points: valid, priceInsights };
    if (valid.length > 0) {
      this.curveCache.set(cacheKey, { cachedAt: Date.now(), result });
    }
    return result;
  }
}

module.exports = new GoogleFlightsService();
