const enrichmentService = require('./enrichmentService');
const googleFlightsService = require('./googleFlightsService');
const {
  AIRPORTS,
  getDistanceKm,
  formatDuration,
  estimateBlockDurationMinutes,
  getCorridorCarriers
} = require('./airports');

class LiveSearchService {
  getTodayIso() {
    // Use local IST calendar date
    const now = new Date();
    const ist = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const y = ist.getFullYear();
    const m = String(ist.getMonth() + 1).padStart(2, '0');
    const d = String(ist.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  getTomorrowIso() {
    return this.addDaysIso(this.getTodayIso(), 1);
  }

  addDaysIso(isoDate, deltaDays) {
    const d = new Date(`${isoDate}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + deltaDays);
    return d.toISOString().slice(0, 10);
  }

  buildVerifyLinks({ origin, destination, departDate, returnDate, adults = 1, cabin = 'economy' }) {
    const orig = (origin || 'DEL').toUpperCase();
    const dest = (destination || 'BOM').toUpperCase();
    const dDate = departDate || this.getTomorrowIso();
    const [yyyy, mm, dd] = dDate.split('-');
    const yy = yyyy.slice(2);
    const isIntl = AIRPORTS[orig]?.country !== 'India' || AIRPORTS[dest]?.country !== 'India';
    const mmtCabin = cabin === 'business' ? 'B' : 'E';

    const gfQuery = returnDate
      ? `Round trip flights from ${orig} to ${dest} departing ${dDate} returning ${returnDate}`
      : `Flights from ${orig} to ${dest} on ${dDate} one way`;

    let mmtItinerary = `${orig}-${dest}-${dd}/${mm}/${yyyy}`;
    if (returnDate && returnDate.includes('-')) {
      const [ry, rm, rd] = returnDate.split('-');
      mmtItinerary += `_${dest}-${orig}-${rd}/${rm}/${ry}`;
    }

    let goUrl = `https://www.goibibo.com/flights/air-${orig}-${dest}-${yyyy}${mm}${dd}-${adults}-0-0-${mmtCabin}-${isIntl ? 'I' : 'D'}/`;
    if (returnDate && returnDate.includes('-')) {
      const [ry, rm, rd] = returnDate.split('-');
      goUrl = `https://www.goibibo.com/flights/air-${orig}-${dest}-${yyyy}${mm}${dd}-${ry}${rm}${rd}-${adults}-0-0-${mmtCabin}-${isIntl ? 'I' : 'D'}/`;
    }

    let skyUrl = `https://www.skyscanner.co.in/transport/flights/${orig.toLowerCase()}/${dest.toLowerCase()}/${yy}${mm}${dd}/?adults=${adults}&cabinclass=${cabin}`;
    if (returnDate && returnDate.includes('-')) {
      const [ry, rm, rd] = returnDate.split('-');
      skyUrl = `https://www.skyscanner.co.in/transport/flights/${orig.toLowerCase()}/${dest.toLowerCase()}/${yy}${mm}${dd}/${ry.slice(2)}${rm}${rd}/?adults=${adults}&cabinclass=${cabin}`;
    }

    return {
      googleFlights: `https://www.google.com/travel/flights?q=${encodeURIComponent(gfQuery)}&curr=INR&hl=en&gl=in`,
      makemytrip: `https://www.makemytrip.com/flight/search?itinerary=${mmtItinerary}&tripType=${returnDate ? 'R' : 'O'}&paxType=A-${adults}_C-0_I-0&intl=${isIntl}&cabinClass=${mmtCabin}`,
      goibibo: goUrl,
      skyscanner: skyUrl
    };
  }

  scoreRealFlight(flight, isDomestic) {
    // Multi-Factor Convenience Index (Stops 40% + Departure Slot 20% + DigiYatra 20% + Baggage/Service 20%)
    const stopsScore = flight.stops === 0 ? 100 : flight.stops === 1 ? 66 : 40;
    const mins = flight.departureMinutes || 600;
    const slotScore = mins >= 390 && mins <= 1260 ? 94 : 68; // 06:30 - 21:00 comfortable hours
    const primary = flight.airline.split(' and ')[0].trim();
    const isIndianCarrier = ['IndiGo', 'Air India', 'Air India Express', 'Akasa Air', 'SpiceJet'].includes(primary);
    const digiYatra = isIndianCarrier || isDomestic;
    const digiScore = digiYatra ? 100 : 50;
    const isFullService = ['Air India', 'Emirates', 'Qatar Airways', 'Etihad Airways', 'Singapore Airlines', 'British Airways', 'Virgin Atlantic', 'Lufthansa', 'Air France'].includes(primary);
    const baggage = isDomestic
      ? (isFullService ? '15kg–25kg Check-in + 7kg Cabin' : '15kg Check-in + 7kg Cabin')
      : (isFullService ? '25kg–2x23kg Check-in + 7kg Cabin' : '20kg Check-in + 7kg Cabin');
    const serviceScore = isFullService ? 96 : 82;

    const convenienceScore = Math.min(
      99,
      Math.round(stopsScore * 0.4 + slotScore * 0.2 + digiScore * 0.2 + serviceScore * 0.2)
    );

    return {
      ...flight,
      digiYatra,
      baggage,
      convenienceScore,
      convenienceBreakdown: {
        directness: stopsScore,
        timingSlot: slotScore,
        digiYatra: digiScore,
        service: serviceScore
      }
    };
  }

  async searchCorridor(params, liveAdsbFlights = []) {
    const todayIso = this.getTodayIso();
    const origin = (params.origin || 'DEL').toUpperCase().trim();
    const destination = (params.destination || 'BOM').toUpperCase().trim();

    let departDate = params.departDate || this.getTomorrowIso();
    if (departDate < todayIso) departDate = todayIso;

    const tripType = params.tripType === 'round' ? 'round' : 'oneway';
    let returnDate = tripType === 'round' ? (params.returnDate || this.addDaysIso(departDate, 1)) : '';
    if (tripType === 'round' && returnDate <= departDate) {
      returnDate = this.addDaysIso(departDate, 1);
    }

    const adults = Math.max(1, Number(params.adults || 1));
    const cabin = params.cabin === 'business' ? 'business' : 'economy';
    const fareType = params.fareType || 'regular';

    const origAp = AIRPORTS[origin] || { code: origin, city: origin, name: `${origin} Airport`, country: 'India' };
    const destAp = AIRPORTS[destination] || { code: destination, city: destination, name: `${destination} Airport`, country: 'India' };
    const isDomestic = origAp.country === 'India' && destAp.country === 'India';

    const distanceKm =
      origAp.lat != null && destAp.lat != null
        ? Math.round(getDistanceKm(origAp.lat, origAp.lon, destAp.lat, destAp.lon))
        : null;
    const estBlockMinutes = estimateBlockDurationMinutes(origAp, destAp);

    const liveAirborneOnRoute = liveAdsbFlights.filter(
      (f) =>
        f.routeVerified &&
        ((f.origin?.code === origin && f.destination?.code === destination) ||
          (f.origin?.code === destination && f.destination?.code === origin))
    );

    // Determine 7-day strip start date (never before today!)
    const twoDaysPrior = this.addDaysIso(departDate, -2);
    const stripStartIso = twoDaysPrior < todayIso ? todayIso : twoDaysPrior;

    // Fetch REAL live flights + metadata, return leg (if round-trip), 7-day real min prices, and live airport METAR in parallel
    const [
      outboundMeta,
      returnMeta,
      sevenDayStrip,
      originWeather,
      destinationWeather
    ] = await Promise.all([
      googleFlightsService
        .fetchFlightsWithMetadata({ origin, destination, departDate, returnDate, tripType, adults, cabin })
        .catch(() => ({ flights: [], priceInsights: null, allRouteAirlines: [] })),
      tripType === 'round'
        ? googleFlightsService
            .fetchFlightsWithMetadata({ origin: destination, destination: origin, departDate: returnDate, tripType: 'oneway', adults, cabin })
            .catch(() => ({ flights: [], priceInsights: null, allRouteAirlines: [] }))
        : Promise.resolve({ flights: [], priceInsights: null, allRouteAirlines: [] }),
      googleFlightsService.fetchSevenDayMinPrices({ origin, destination, startDateIso: stripStartIso, departDate, tripType, returnDate, adults, cabin }).catch(() => []),
      origAp.icao ? enrichmentService.getWeatherForIcao(origAp.icao) : Promise.resolve(null),
      destAp.icao ? enrichmentService.getWeatherForIcao(destAp.icao) : Promise.resolve(null)
    ]);

    const rawOutbound = outboundMeta?.flights || [];
    const rawReturn = returnMeta?.flights || [];
    const allRouteAirlines = outboundMeta?.allRouteAirlines || [];
    const priceInsights = outboundMeta?.priceInsights || null;

    const flights = rawOutbound.map((f) => this.scoreRealFlight(f, isDomestic));
    const returnFlights = rawReturn.map((f) => this.scoreRealFlight(f, isDomestic));

    const priced = flights.filter((f) => f.priceInr != null);
    const nonstop = flights.filter((f) => f.stops === 0);
    const nonstopPriced = nonstop.filter((f) => f.priceInr != null);

    const cheapestInr = priced.length ? Math.min(...priced.map((f) => f.priceInr)) : null;
    const nonstopCheapestInr = nonstopPriced.length ? Math.min(...nonstopPriced.map((f) => f.priceInr)) : null;
    const fastestFlight = flights.length ? [...flights].sort((a, b) => (a.durationMinutes || 9999) - (b.durationMinutes || 9999))[0] : null;
    const bestOverallFlight = flights.length
      ? [...flights].sort((a, b) => {
          const scoreA = a.convenienceScore * 100 - (a.priceInr || 99999) * 0.01;
          const scoreB = b.convenienceScore * 100 - (b.priceInr || 99999) * 0.01;
          return scoreB - scoreA;
        })[0]
      : null;

    const verifyLinks = this.buildVerifyLinks({
      origin,
      destination,
      departDate,
      returnDate: tripType === 'round' ? returnDate : '',
      adults,
      cabin
    });

    const operatingCarriers = getCorridorCarriers(origin, destination);

    return {
      origin: origAp,
      destination: destAp,
      todayIso,
      departDate,
      returnDate: tripType === 'round' ? returnDate : null,
      tripType,
      adults,
      cabin,
      fareType,
      distanceKm,
      estimatedBlockDuration: estBlockMinutes ? formatDuration(estBlockMinutes) : null,
      isLiveRealData: flights.length > 0,
      source: flights.length > 0 ? 'Google Flights Live' : 'Corridor Fallback',
      totalResults: flights.length,
      cheapestInr,
      nonstopCheapestInr,
      fastestDuration: fastestFlight?.duration || (estBlockMinutes ? formatDuration(estBlockMinutes) : null),
      bestScore: bestOverallFlight?.convenienceScore || null,
      bestPriceInr: bestOverallFlight?.priceInr || cheapestInr,
      flights,
      returnFlights,
      allRouteAirlines,
      priceInsights,
      sevenDayStrip,
      originWeather,
      destinationWeather,
      operatingCarriers,
      verifyLinks,
      liveAirborneOnRoute
    };
  }

  async getLivePriceIntel(originCode = 'DEL', destCode = 'BOM', options = {}) {
    const orig = AIRPORTS[originCode] || AIRPORTS.DEL;
    const dest = AIRPORTS[destCode] || AIRPORTS.BOM;
    const distKm = Math.round(getDistanceKm(orig.lat, orig.lon, dest.lat, dest.lon));
    const cabin = options.cabin === 'business' ? 'business' : 'economy';
    const tripType = options.tripType === 'round' ? 'round' : 'oneway';

    let curvePoints = [];
    let priceInsights = null;
    try {
      const curveRes = await googleFlightsService.fetchPriceCurve({
        origin: orig.code,
        destination: dest.code,
        cabin,
        tripType
      });
      if (Array.isArray(curveRes)) {
        curvePoints = curveRes;
      } else if (curveRes) {
        curvePoints = curveRes.points || [];
        priceInsights = curveRes.priceInsights || null;
      }
    } catch (e) {}

    if (curvePoints.length >= 3) {
      const prices = curvePoints.map((p) => p.lowestPrice);
      const minP = Math.min(...prices);
      const maxP = Math.max(...prices);
      const avgP = Math.round(prices.reduce((a, b) => a + b, 0) / prices.length);
      const currentPrice = curvePoints[0].lowestPrice;
      const cheapestDay = curvePoints.find((p) => p.lowestPrice === minP);
      const nearLow = currentPrice <= minP * 1.06;

      const historySeries = Array.isArray(priceInsights?.historySeries) ? priceInsights.historySeries : [];
      const history = historySeries.length
        ? historySeries.map((pt, idx) => {
            const d = new Date(pt.timestampMs);
            return {
              dayOffset: idx - historySeries.length,
              dateStr: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }),
              dayOfWeek: d.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' }),
              price: pt.price,
              isHistory: true,
              isBestDay: priceInsights?.typicalLow != null && pt.price <= priceInsights.typicalLow
            };
          })
        : [
            {
              dayOffset: 0,
              dateStr: 'Tomorrow',
              dayOfWeek: curvePoints[0].dayOfWeek,
              price: currentPrice,
              isToday: true
            }
          ];

      const typicalRangeNote =
        priceInsights?.typicalLow && priceInsights?.typicalHigh
          ? ` Google Flights typical price range: ₹${priceInsights.typicalLow.toLocaleString('en-IN')}–₹${priceInsights.typicalHigh.toLocaleString('en-IN')}.`
          : '';

      return {
        isLiveCarrierData: true,
        source: 'Google Flights Live Multi-Date Prices (100% Free)',
        origin: orig,
        destination: dest,
        distanceKm: distKm,
        currency: 'INR',
        currentPrice,
        basePrice: avgP,
        lowestRecorded: minP,
        highestRecorded: maxP,
        priceInsights,
        history,
        forecast: curvePoints.map((p) => ({
          dayOffset: p.dayOffset,
          isoDate: p.isoDate,
          dateStr: p.dateStr,
          dayOfWeek: p.dayOfWeek,
          projectedPrice: p.lowestPrice,
          nonstopLowestPrice: p.nonstopLowestPrice,
          confidence: 100,
          isDip: p.lowestPrice === minP
        })),
        recommendation: {
          action: nearLow ? 'BUY NOW' : 'FLEX DATES',
          summary: `Live lowest ${cabin} ${tripType === 'round' ? 'round-trip' : 'one-way'} fare is ₹${minP.toLocaleString('en-IN')} on ${cheapestDay.dayOfWeek}, ${cheapestDay.dateStr} (tomorrow starts at ₹${currentPrice.toLocaleString('en-IN')}).`,
          details: `Live Google Flights prices across the next 28 days range from ₹${minP.toLocaleString('en-IN')} to ₹${maxP.toLocaleString('en-IN')} (${curvePoints[0].flightCount}+ daily itineraries).${typicalRangeNote}`,
          bestBookingDayOfWeek: `${cheapestDay.dayOfWeek}, ${cheapestDay.dateStr}`,
          potentialSavings: Math.max(0, maxP - minP)
        }
      };
    }

    // Fallback only if Google Flights unreachable
    const isDomestic = orig.country === 'India' && dest.country === 'India';
    const base = Math.round((isDomestic ? 2400 + distKm * 2.15 : 9500 + distKm * 6.4) * (cabin === 'business' ? 2.6 : 1) * (tripType === 'round' ? 1.94 : 1));
    return {
      isLiveCarrierData: false,
      source: 'Fallback Distance Benchmark',
      origin: orig,
      destination: dest,
      distanceKm: distKm,
      currency: 'INR',
      currentPrice: base,
      basePrice: base,
      lowestRecorded: base,
      highestRecorded: base,
      history: [{ dayOffset: 0, dateStr: 'Today', dayOfWeek: 'Today', price: base, isToday: true }],
      forecast: [{ dayOffset: 7, dateStr: '+7d', dayOfWeek: 'Next Wk', projectedPrice: base, confidence: 70 }],
      recommendation: {
        action: 'CHECK LIVE',
        summary: `Benchmark ₹${base.toLocaleString('en-IN')} for ${orig.code} → ${dest.code}.`,
        details: 'Could not reach live fare feed right now.',
        bestBookingDayOfWeek: 'Tuesday / Wednesday',
        potentialSavings: 0
      }
    };
  }
}

module.exports = new LiveSearchService();
