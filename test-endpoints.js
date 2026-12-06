const http = require('http');

function request(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch (e) {
          resolve({ status: res.statusCode, body: data });
        }
      });
    });
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function runTests() {
  console.log('🚀 Starting AeroTrack Real-Data & Full Feature Verification...');

  // Always spin up an isolated test server on port 3099 so we test the latest code cleanly
  process.env.PORT = '3099';
  const { server } = require('./server');
  let flightsRes = { status: 0, body: [] };
  for (let i = 0; i < 14; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    flightsRes = await request('http://localhost:3099/api/flights');
    if (Array.isArray(flightsRes.body) && flightsRes.body.filter((f) => !f.isWatchlist && f.routeVerified).length >= 5) {
      break;
    }
  }

  const BASE = 'http://localhost:3099';
  let failed = false;

  try {
    // 1. Live ADS-B Flights
    assert(flightsRes.status === 200 && Array.isArray(flightsRes.body), '/api/flights must return 200 array');
    const verified = flightsRes.body.filter((f) => !f.isWatchlist && f.routeVerified);
    assert(verified.length >= 5, `expected live verified ADS-B routes, got ${verified.length}`);
    console.log(`✔ [GET /api/flights] Total: ${flightsRes.body.length}, Verified Routes: ${verified.length}`);

    for (const f of flightsRes.body) {
      if (!f.routeVerified && f.isGenuineLiveData) {
        assert(f.origin === null && f.destination === null, `Unverified flight ${f.flightNumber} must not guess route`);
      }
    }

    // 2. Enriched Telemetry (Planespotters photo + METAR + IST ETA)
    if (verified.length > 0) {
      const target = verified.find((f) => f.registration) || verified[0];
      const telemRes = await request(`${BASE}/api/flights/${target.id}/telemetry`);
      assert(telemRes.status === 200, 'telemetry must return 200');
      console.log(`✔ [GET /api/flights/:id/telemetry] ${telemRes.body.flightNumber} (${telemRes.body.origin?.code}->${telemRes.body.destination?.code}) | IST: ${telemRes.body.departureTime} -> ${telemRes.body.arrivalTime} | Photo: ${Boolean(telemRes.body.photo?.src)}`);
    }

    // 3. Real Live Google Flights Search (One Way)
    const searchRes = await request(`${BASE}/api/search?origin=HYD&destination=BOM&departDate=2026-12-10&tripType=oneway&adults=1&cabin=economy`);
    assert(searchRes.status === 200, '/api/search must return 200');
    assert(searchRes.body.isLiveRealData === true && searchRes.body.flights.length > 5, 'must return real Google Flights itineraries');
    assert(searchRes.body.cheapestInr > 1000, 'must return real cheapestInr');
    assert(searchRes.body.sevenDayStrip.length === 7, '7-day strip required');
    const dec10Strip = searchRes.body.sevenDayStrip.find((d) => d.isoDate === '2026-12-10');
    assert(dec10Strip && dec10Strip.dayLabel.includes('10 Dec'), `7-day strip IST date mismatch: ${JSON.stringify(dec10Strip)}`);
    const dec10StripExpected = searchRes.body.cheapestInr;
    if (dec10Strip.minPriceInr != null) {
      assert(Math.abs(dec10Strip.minPriceInr - dec10StripExpected) < 500, `Strip minPriceInr (${dec10Strip.minPriceInr}) should match 2026-12-10 cheapest (${dec10StripExpected})`);
    }
    const first = searchRes.body.flights[0];
    console.log(`✔ [GET /api/search One-Way HYD->BOM] ${searchRes.body.flights.length} real flights | Cheapest: ₹${searchRes.body.cheapestInr} | #1: ${first.flightNumber} ${first.airline} (${first.departureTime}->${first.arrivalTime}) ₹${first.priceInr}`);

    // 4. Real Live Google Flights Search (Round Trip)
    const rtRes = await request(`${BASE}/api/search?origin=DEL&destination=BOM&departDate=2026-12-08&returnDate=2026-12-11&tripType=round&adults=1&cabin=economy`);
    assert(rtRes.status === 200 && rtRes.body.tripType === 'round', 'round trip flag required');
    assert(rtRes.body.flights.length > 5 && rtRes.body.returnFlights.length > 5, 'both outbound and return legs must populate');
    console.log(`✔ [GET /api/search Round-Trip DEL<->BOM] Outbound: ${rtRes.body.flights.length}, Return: ${rtRes.body.returnFlights.length}, Total From: ₹${rtRes.body.cheapestInr}`);

    // 5. Real Multi-Date Live Price Curve
    const trendRes = await request(`${BASE}/api/prices/trends?origin=HYD&destination=BOM`);
    assert(trendRes.status === 200 && trendRes.body.isLiveCarrierData === true && trendRes.body.forecast.length >= 5, 'live Google Flights price curve required');
    console.log(`✔ [GET /api/prices/trends] Live points: ${trendRes.body.forecast.length} | Lowest: ₹${trendRes.body.lowestRecorded}`);

    // 6. Deals, Fleet Summary, Stats
    const dealsRes = await request(`${BASE}/api/deals`);
    assert(dealsRes.status === 200 && dealsRes.body.length > 0, 'deals valid');
    const fleetRes = await request(`${BASE}/api/fleet/summary`);
    assert(fleetRes.status === 200 && Array.isArray(fleetRes.body.topAirlines), 'fleet summary valid');
    const statsRes = await request(`${BASE}/api/stats`);
    assert(statsRes.status === 200, 'stats valid');

    // 7. Watchlist Create -> Edit -> Delete
    const postRes = await request(`${BASE}/api/flights`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ flightNumber: '6E-5245', airline: 'IndiGo', origin: 'HYD', destination: 'BOM', departureTime: '5:05 AM', arrivalTime: '6:50 AM', status: 'Scheduled' })
    });
    assert(postRes.status === 201, 'POST watchlist entry must succeed');
    const putRes = await request(`${BASE}/api/flights/${postRes.body.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gate: '18A', status: 'Boarding' })
    });
    assert(putRes.status === 200 && putRes.body.gate === '18A', 'PUT watchlist edit must succeed');
    const delRes = await request(`${BASE}/api/flights/${postRes.body.id}`, { method: 'DELETE' });
    assert(delRes.status === 200, 'DELETE watchlist entry must succeed');
    console.log('✔ [POST + PUT + DELETE /api/flights] Watchlist CRUD verified.');

    console.log('\n✨ ALL REAL-DATA & FULL OPERATIONAL CHECKS PASSED!\n');
  } catch (err) {
    failed = true;
    console.error('❌ Verification failed:', err);
  } finally {
    server.close();
    process.exit(failed ? 1 : 0);
  }
}

runTests();
