const adsbService = require('../services/adsbService');
const liveSearchService = require('../services/liveSearchService');
const { AIRPORTS, getDistanceKm, formatDuration, estimateBlockDurationMinutes } = require('../services/airports');

const OFFICIAL_TRAVEL_PROGRAMS = [
  {
    id: 'prog-digiyatra',
    code: 'DIGIYATRA',
    title: 'DigiYatra Biometric Fast-Track',
    discountText: 'Paperless facial biometric terminal entry & security at 24+ Indian airports',
    tag: 'Airport Fast-Track',
    category: 'Airport Utility',
    applicableAirlines: ['IndiGo', 'Air India', 'Air India Express', 'Akasa Air', 'SpiceJet'],
    officialUrl: 'https://www.digiyatrafoundation.com',
    expiry: 'Free via DigiYatra Mobile App'
  },
  {
    id: 'prog-indigo-bluchip',
    code: '6E BLUCHIP',
    title: 'IndiGo BluChip Loyalty',
    discountText: 'Earn BluChips on direct IndiGo flights & add-ons with zero blackout dates',
    tag: 'Airline Loyalty',
    category: 'Loyalty',
    applicableAirlines: ['IndiGo'],
    officialUrl: 'https://www.goindigo.in/loyalty/bluchip.html',
    expiry: 'Direct booking avoids third-party convenience fees'
  },
  {
    id: 'prog-ai-maharaja',
    code: 'MAHARAJA CLUB',
    title: 'Air India Maharaja Club',
    discountText: 'Earn Maharaja Points across Air India & Star Alliance with complimentary cabin meals',
    tag: 'Full-Service',
    category: 'Loyalty',
    applicableAirlines: ['Air India'],
    officialUrl: 'https://www.airindia.com/in/en/maharaja-club.html',
    expiry: 'Free membership • Includes ex-Vistara network'
  },
  {
    id: 'prog-student-concession',
    code: 'STUDENT FARE',
    title: 'DGCA Student Fare & Extra Baggage',
    discountText: 'Up to 10% base fare concession + 10kg extra check-in baggage with valid Student ID',
    tag: 'Special Fare',
    category: 'Concession',
    applicableAirlines: ['IndiGo', 'Air India', 'Air India Express', 'Akasa Air', 'SpiceJet'],
    officialUrl: 'https://www.goindigo.in/add-on-services/student-discount.html',
    expiry: 'Valid college photo ID required at airport check-in'
  },
  {
    id: 'prog-senior-armed',
    code: 'SENIOR & DEFENCE',
    title: 'Senior Citizen (60+) & Armed Forces Fares',
    discountText: 'Official carrier fare concessions & priority boarding for 60+ seniors and Defence personnel',
    tag: 'Special Fare',
    category: 'Concession',
    applicableAirlines: ['IndiGo', 'Air India', 'Air India Express', 'SpiceJet'],
    officialUrl: 'https://www.airindia.com/in/en/book/special-offers/concessionary-fares.html',
    expiry: 'Selectable under Special Fares on airline websites'
  }
];

class FlightStore {
  constructor() {
    this.deals = OFFICIAL_TRAVEL_PROGRAMS;
    this.watchlistFlights = [];
    this.isMongoConnected = false;
    this.mongoModel = null;

    adsbService.pollLiveAirspace();
    setInterval(() => adsbService.pollLiveAirspace(), 25000);
    setInterval(() => adsbService.deadReckonStep(), 2500);
  }

  setMongoModel(model) {
    this.mongoModel = model;
  }

  async setMongoStatus(status) {
    this.isMongoConnected = status;
    if (status && this.mongoModel) {
      try {
        await this.mongoModel.deleteMany({
          $or: [
            { flightNumber: /^TEST-/i },
            { airline: { $in: ['AeroGlobal Airways', 'AeroTrack Direct', 'Watchlist Entry'] } }
          ]
        });
        const docs = await this.mongoModel.find().sort({ timestamp: -1 }).limit(50).lean();
        if (docs.length > 0) {
          this.watchlistFlights = docs
            .filter((d) => !/^TEST-/i.test(d.flightNumber || ''))
            .map((d) => this.buildWatchlistObject({
              id: String(d._id),
              flightNumber: d.flightNumber,
              origin: d.origin,
              destination: d.destination,
              airline: d.airline,
              status: d.status,
              departureTime: d.departureTime,
              arrivalTime: d.arrivalTime,
              terminal: d.terminal,
              gate: d.gate,
              notes: d.notes,
              timestamp: d.timestamp
            }));
        }
      } catch (e) {}
    }
  }

  get flights() {
    return [...this.watchlistFlights, ...adsbService.getFlights()];
  }

  getAllFlights(filters = {}) {
    let result = this.flights;

    if (filters.verifiedOnly === 'true') {
      result = result.filter((f) => f.routeVerified === true || f.isWatchlist === true);
    }

    if (filters.flightType && filters.flightType !== 'all') {
      result = result.filter((f) => f.flightType === filters.flightType);
    }

    if (filters.search) {
      const q = filters.search.toLowerCase().trim();
      result = result.filter((f) =>
        (f.flightNumber && f.flightNumber.toLowerCase().includes(q)) ||
        (f.callsign && f.callsign.toLowerCase().includes(q)) ||
        (f.registration && f.registration.toLowerCase().includes(q)) ||
        (f.icao24 && f.icao24.toLowerCase().includes(q)) ||
        (f.squawk && f.squawk.toLowerCase().includes(q)) ||
        (f.airline && f.airline.toLowerCase().includes(q)) ||
        (f.aircraft && f.aircraft.toLowerCase().includes(q)) ||
        (f.origin?.city && f.origin.city.toLowerCase().includes(q)) ||
        (f.destination?.city && f.destination.city.toLowerCase().includes(q)) ||
        (f.origin?.code && f.origin.code.toLowerCase().includes(q)) ||
        (f.destination?.code && f.destination.code.toLowerCase().includes(q))
      );
    }

    if (filters.origin && filters.origin !== 'all') {
      const orig = filters.origin.toUpperCase().trim();
      result = result.filter(
        (f) => f.origin?.code === orig || (f.origin?.city && f.origin.city.toUpperCase().includes(orig))
      );
    }

    if (filters.destination && filters.destination !== 'all') {
      const dest = filters.destination.toUpperCase().trim();
      result = result.filter(
        (f) => f.destination?.code === dest || (f.destination?.city && f.destination.city.toUpperCase().includes(dest))
      );
    }

    result.sort((a, b) => {
      if (Boolean(a.isWatchlist) !== Boolean(b.isWatchlist)) {
        return Number(Boolean(a.isWatchlist)) - Number(Boolean(b.isWatchlist));
      }
      if (Boolean(b.routeVerified) !== Boolean(a.routeVerified)) {
        return Number(Boolean(b.routeVerified)) - Number(Boolean(a.routeVerified));
      }
      return (b.altitude || 0) - (a.altitude || 0);
    });

    return result;
  }

  getFlightById(id) {
    if (!id) return null;
    const cleanId = String(id).toLowerCase().trim();
    return this.flights.find(
      (f) =>
        (f.id && f.id.toLowerCase() === cleanId) ||
        (f._id && String(f._id).toLowerCase() === cleanId) ||
        (f.flightNumber && f.flightNumber.toLowerCase() === cleanId) ||
        (f.callsign && f.callsign.toLowerCase() === cleanId) ||
        (f.icao24 && f.icao24.toLowerCase() === cleanId)
    );
  }

  async getEnrichedFlightById(id) {
    const flight = this.getFlightById(id);
    if (!flight) return null;
    if (!flight.isGenuineLiveData) return flight;
    return adsbService.enrichSelectedFlight(flight);
  }

  buildWatchlistObject(data) {
    const id = data.id || 'watch-' + Date.now().toString(36);
    const originCode = (data.origin || 'DEL').toUpperCase().trim();
    const destCode = (data.destination || 'BOM').toUpperCase().trim();

    const originAirport = AIRPORTS[originCode] || {
      code: originCode,
      name: `${originCode} Airport`,
      city: originCode,
      country: 'India',
      lat: 28.5562,
      lon: 77.1
    };
    const destAirport = AIRPORTS[destCode] || {
      code: destCode,
      name: `${destCode} Airport`,
      city: destCode,
      country: 'India',
      lat: 19.0896,
      lon: 72.8656
    };

    const isDomestic = originAirport.country === 'India' && destAirport.country === 'India';
    const distKm = Math.round(getDistanceKm(originAirport.lat, originAirport.lon, destAirport.lat, destAirport.lon));
    const estMins = estimateBlockDurationMinutes(originAirport, destAirport) || 120;

    return {
      id,
      _id: id,
      isWatchlist: true,
      icao24: null,
      callsign: (data.flightNumber || 'WATCH-1').toUpperCase().trim(),
      flightNumber: (data.flightNumber || 'WATCH-1').toUpperCase().trim(),
      airline: data.airline || 'Watchlist Corridor',
      airlineCode: (data.flightNumber ? data.flightNumber.split(/[-\s]/)[0] : 'WL').toUpperCase().slice(0, 3),
      originCountry: originAirport.country,
      flightType: isDomestic ? 'domestic' : 'international',
      registration: null,
      aircraft: data.aircraft || 'Tracked Flight',
      origin: originAirport,
      destination: destAirport,
      routeVerified: false,
      routeSource: 'User Watchlist',
      currentLat: (originAirport.lat + destAirport.lat) / 2,
      currentLon: (originAirport.lon + destAirport.lon) / 2,
      altitude: data.status === 'On Ground' ? 0 : 34000,
      speed: data.status === 'On Ground' ? 0 : 450,
      heading: 180,
      verticalRate: 0,
      squawk: null,
      status: data.status || 'Watchlist',
      progress: 0.5,
      distanceKm: distKm,
      distanceRemainingKm: Math.round(distKm / 2),
      estimatedBlockDuration: formatDuration(estMins),
      departureTime: data.departureTime || null,
      arrivalTime: data.arrivalTime || null,
      terminal: data.terminal || null,
      gate: data.gate || null,
      notes: data.notes || '',
      currentPrice: null,
      basePrice: null,
      currency: 'INR',
      source: 'Personal Watchlist',
      isGenuineLiveData: false,
      timestamp: data.timestamp || new Date().toISOString()
    };
  }

  addFlight(data) {
    const entry = this.buildWatchlistObject(data);
    this.watchlistFlights.unshift(entry);
    return entry;
  }

  updateFlight(id, patch = {}) {
    const cleanId = String(id).toLowerCase().trim();
    const idx = this.watchlistFlights.findIndex(
      (f) => f.id.toLowerCase() === cleanId || (f._id && String(f._id).toLowerCase() === cleanId)
    );
    if (idx === -1) return null;

    const existing = this.watchlistFlights[idx];
    const updated = this.buildWatchlistObject({
      id: existing.id,
      flightNumber: patch.flightNumber ?? existing.flightNumber,
      origin: patch.origin ?? existing.origin?.code,
      destination: patch.destination ?? existing.destination?.code,
      airline: patch.airline ?? existing.airline,
      status: patch.status ?? existing.status,
      departureTime: patch.departureTime !== undefined ? patch.departureTime : existing.departureTime,
      arrivalTime: patch.arrivalTime !== undefined ? patch.arrivalTime : existing.arrivalTime,
      terminal: patch.terminal !== undefined ? patch.terminal : existing.terminal,
      gate: patch.gate !== undefined ? patch.gate : existing.gate,
      notes: patch.notes !== undefined ? patch.notes : existing.notes,
      timestamp: existing.timestamp
    });

    this.watchlistFlights[idx] = updated;
    return updated;
  }

  deleteFlight(id) {
    const cleanId = String(id).toLowerCase().trim();
    const watchIdx = this.watchlistFlights.findIndex(
      (f) => f.id.toLowerCase() === cleanId || f.flightNumber.toLowerCase() === cleanId
    );
    if (watchIdx !== -1) {
      return this.watchlistFlights.splice(watchIdx, 1)[0];
    }
    return null;
  }

  async searchCorridor(params) {
    return liveSearchService.searchCorridor(params, adsbService.getFlights());
  }

  async getPriceTrends({ flightId, origin, destination, cabin, tripType } = {}) {
    let origCode = origin ? origin.toUpperCase() : null;
    let destCode = destination ? destination.toUpperCase() : null;
    const targetFlight = flightId ? this.getFlightById(flightId) : null;

    if (!origCode || !destCode) {
      if (targetFlight?.origin?.code && targetFlight?.destination?.code) {
        origCode = targetFlight.origin.code;
        destCode = targetFlight.destination.code;
      } else {
        const firstVerified = this.flights.find((f) => f.routeVerified && f.origin?.code && f.destination?.code);
        origCode = origCode || firstVerified?.origin?.code || 'DEL';
        destCode = destCode || firstVerified?.destination?.code || 'BOM';
      }
    }

    const intel = await liveSearchService.getLivePriceIntel(origCode, destCode, { cabin, tripType });
    return {
      flightId: targetFlight?.id || `${origCode}-${destCode}`,
      flightNumber: targetFlight?.flightNumber || `${origCode} ➔ ${destCode}`,
      airline: targetFlight?.airline || 'Live Route Market',
      verifyLinks: liveSearchService.buildVerifyLinks({ origin: origCode, destination: destCode, cabin }),
      ...intel
    };
  }

  getDeals() {
    return this.deals;
  }

  getRecommendations() {
    const live = adsbService.getFlights();
    const verified = live.filter((f) => f.routeVerified);
    if (verified.length === 0) {
      return { mode: 'waiting_for_live_routes', items: [] };
    }

    const fastestAirborne = [...verified].sort((a, b) => (b.speed || 0) - (a.speed || 0))[0];
    const highestAltitude = [...verified].sort((a, b) => (b.altitude || 0) - (a.altitude || 0))[0];
    const closestArrival = [...verified]
      .filter((f) => f.status !== 'On Ground' && f.distanceRemainingKm != null)
      .sort((a, b) => a.distanceRemainingKm - b.distanceRemainingKm)[0] || verified[0];

    return {
      mode: 'live_airspace',
      fastestAirborne: fastestAirborne
        ? {
            ...fastestAirborne,
            recommendationBadge: 'Fastest Live Ground Speed',
            recommendationReason: `${fastestAirborne.flightNumber} (${fastestAirborne.airline}) at ${fastestAirborne.speed} kts on ${fastestAirborne.origin.code} → ${fastestAirborne.destination.code}.`
          }
        : null,
      highestCruise: highestAltitude
        ? {
            ...highestAltitude,
            recommendationBadge: 'Highest Flight Level',
            recommendationReason: `${highestAltitude.flightNumber} cruising at ${highestAltitude.altitude.toLocaleString()} ft (${highestAltitude.aircraft}).`
          }
        : null,
      nearestArrival: closestArrival
        ? {
            ...closestArrival,
            recommendationBadge: 'Closest to Arrival',
            recommendationReason: `${closestArrival.flightNumber} is ${closestArrival.distanceRemainingKm} km from ${closestArrival.destination.city} (est. in ${closestArrival.remainingStr || '—'}).`
          }
        : null
    };
  }

  getFleetSummary() {
    const live = adsbService.getFlights();
    const byAirline = new Map();
    const byAircraft = new Map();

    live.forEach((f) => {
      const aName = f.airline || 'Other';
      byAirline.set(aName, (byAirline.get(aName) || 0) + 1);
      const acName = f.aircraft || 'Unknown';
      if (acName !== 'Aircraft Type Pending') {
        byAircraft.set(acName, (byAircraft.get(acName) || 0) + 1);
      }
    });

    return {
      health: adsbService.getHealth(),
      topAirlines: Array.from(byAirline.entries()).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, count]) => ({ name, count })),
      topAircraft: Array.from(byAircraft.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([model, count]) => ({ model, count }))
    };
  }

  getStats() {
    const live = adsbService.getFlights();
    const health = adsbService.getHealth();
    return {
      totalTracked: live.length,
      inFlight: live.filter((f) => f.status !== 'On Ground' && f.status !== 'Taxiing').length,
      onGround: live.filter((f) => f.status === 'On Ground' || f.status === 'Taxiing').length,
      verifiedRoutes: live.filter((f) => f.routeVerified).length,
      watchlistCount: this.watchlistFlights.length,
      activeProgramsCount: this.deals.length,
      telemetrySource: health.feedName,
      isGenuineLiveData: health.connected,
      lastSync: health.lastSync,
      freeApis: [
        'ADSB.lol 1090MHz Live Feed',
        'OpenSky Network ADS-B',
        'ADSBDB Callsign Routes',
        'HexDB Airframe Registry',
        'Planespotters.net Aircraft Photos',
        'AviationWeather.gov Live METAR'
      ],
      databaseMode: this.isMongoConnected ? 'MongoDB + Live ADS-B' : 'Memory Store + Live ADS-B'
    };
  }
}

module.exports = new FlightStore();
