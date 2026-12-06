// AeroTrack Client Static Fallback Store
// Activated ONLY if the Node.js backend is unreachable (e.g., static GitHub Pages preview).
// Clearly labels all data as offline/reference — never presents static records as live ADS-B or live fares.

(function () {
  const AIRPORTS = {
    DEL: { code: 'DEL', name: 'Indira Gandhi International Airport', city: 'New Delhi', country: 'India', lat: 28.5562, lon: 77.1000 },
    BOM: { code: 'BOM', name: 'Chhatrapati Shivaji Maharaj Intl', city: 'Mumbai', country: 'India', lat: 19.0896, lon: 72.8656 },
    BLR: { code: 'BLR', name: 'Kempegowda International', city: 'Bengaluru', country: 'India', lat: 13.1986, lon: 77.7066 },
    HYD: { code: 'HYD', name: 'Rajiv Gandhi International', city: 'Hyderabad', country: 'India', lat: 17.2403, lon: 78.4294 },
    MAA: { code: 'MAA', name: 'Chennai International', city: 'Chennai', country: 'India', lat: 12.9941, lon: 80.1709 },
    CCU: { code: 'CCU', name: 'Netaji Subhash Chandra Bose Intl', city: 'Kolkata', country: 'India', lat: 22.6547, lon: 88.4467 },
    GOI: { code: 'GOI', name: 'Goa Dabolim International', city: 'Goa (Dabolim)', country: 'India', lat: 15.3808, lon: 73.8314 },
    GOX: { code: 'GOX', name: 'Manohar International (Mopa)', city: 'Goa (Mopa)', country: 'India', lat: 15.7364, lon: 73.8683 },
    COK: { code: 'COK', name: 'Cochin International', city: 'Kochi', country: 'India', lat: 10.1518, lon: 76.3930 },
    AMD: { code: 'AMD', name: 'Sardar Vallabhbhai Patel Intl', city: 'Ahmedabad', country: 'India', lat: 23.0772, lon: 72.6347 },
    DXB: { code: 'DXB', name: 'Dubai International', city: 'Dubai', country: 'UAE', lat: 25.2532, lon: 55.3657 },
    SIN: { code: 'SIN', name: 'Singapore Changi', city: 'Singapore', country: 'Singapore', lat: 1.3644, lon: 103.9915 },
    LHR: { code: 'LHR', name: 'London Heathrow', city: 'London', country: 'UK', lat: 51.4700, lon: -0.4543 },
    JFK: { code: 'JFK', name: 'John F. Kennedy Intl', city: 'New York', country: 'USA', lat: 40.6413, lon: -73.7781 }
  };

  function getDistanceKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  class StandaloneStore {
    constructor() {
      this.flights = [];
      this.deals = [
        {
          id: 'prog-digiyatra',
          code: 'DIGIYATRA',
          title: 'DigiYatra Biometric Fast-Track',
          discountText: 'Facial biometric entry & security at 24+ Indian airports',
          tag: 'Airport Fast-Track',
          officialUrl: 'https://www.digiyatrafoundation.com',
          expiry: 'Free via DigiYatra App'
        },
        {
          id: 'prog-indigo-bluchip',
          code: '6E BLUCHIP',
          title: 'IndiGo BluChip Loyalty Program',
          discountText: 'Earn BluChips on direct IndiGo bookings',
          tag: 'Airline Loyalty',
          officialUrl: 'https://www.goindigo.in/loyalty/bluchip.html',
          expiry: 'Direct booking avoids OTA convenience fees'
        }
      ];
    }

    getAllFlights() {
      return this.flights;
    }

    getFlightById(id) {
      return this.flights.find((f) => f.id === id) || null;
    }

    addFlight(data) {
      const origin = AIRPORTS[(data.origin || 'DEL').toUpperCase()] || AIRPORTS.DEL;
      const destination = AIRPORTS[(data.destination || 'BOM').toUpperCase()] || AIRPORTS.BOM;
      const entry = {
        id: 'watch-' + Date.now().toString(36),
        flightNumber: (data.flightNumber || 'WATCH-1').toUpperCase(),
        airline: 'Watchlist Entry',
        origin,
        destination,
        routeVerified: false,
        status: data.status || 'Watchlist',
        altitude: 0,
        speed: 0,
        currentLat: origin.lat,
        currentLon: origin.lon,
        source: 'Offline Watchlist',
        isGenuineLiveData: false
      };
      this.flights.unshift(entry);
      return entry;
    }

    deleteFlight(id) {
      const idx = this.flights.findIndex((f) => f.id === id);
      if (idx === -1) return null;
      return this.flights.splice(idx, 1)[0];
    }

    getDeals() {
      return this.deals;
    }

    getRecommendations() {
      return { mode: 'offline', items: [] };
    }

    getPriceTrends(origin = 'DEL', destination = 'BOM') {
      const orig = AIRPORTS[origin] || AIRPORTS.DEL;
      const dest = AIRPORTS[destination] || AIRPORTS.BOM;
      const distKm = Math.round(getDistanceKm(orig.lat, orig.lon, dest.lat, dest.lon));
      const base = Math.round(2400 + distKm * 2.15);
      const history = [];
      const forecast = [];
      const now = new Date();
      for (let i = 45; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        history.push({
          dateStr: i === 0 ? 'Today' : d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' }),
          dayOfWeek: d.toLocaleDateString('en-IN', { weekday: 'short' }),
          price: Math.round(base * (1 + Math.sin(i * 0.35) * 0.04))
        });
      }
      for (let i = 1; i <= 30; i++) {
        const d = new Date(now);
        d.setDate(d.getDate() + i);
        forecast.push({
          dateStr: d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' }),
          dayOfWeek: d.toLocaleDateString('en-IN', { weekday: 'short' }),
          projectedPrice: Math.round(base * (1 + (i / 30) * 0.14)),
          confidence: Math.max(62, Math.round(92 - i * 0.9))
        });
      }
      return {
        isLiveCarrierData: false,
        origin: orig,
        destination: dest,
        distanceKm: distKm,
        currentPrice: base,
        history,
        forecast,
        recommendation: {
          action: 'OFFLINE MODEL',
          summary: `Start the Node.js server (npm start) for live ADS-B telemetry and API connectivity.`,
          details: 'Static fallback mode cannot query live ADS-B or Google Flights APIs.',
          bestBookingDayOfWeek: 'Tuesday / Wednesday'
        }
      };
    }

    getStats() {
      return {
        totalTracked: 0,
        inFlight: 0,
        verifiedRoutes: 0,
        telemetrySource: 'Offline (Start Node server for live ADS-B)',
        isGenuineLiveData: false,
        databaseMode: 'Static Preview Mode'
      };
    }
  }

  window.AeroStandaloneStore = StandaloneStore;
})();
