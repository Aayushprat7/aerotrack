const express = require('express');
const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config();

const flightStore = require('./data/store');
const enrichmentService = require('./services/enrichmentService');
const { AIRPORTS } = require('./services/airports');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/node_modules', express.static(path.join(__dirname, 'node_modules')));

app.get('/radar', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/flights', (req, res) => res.sendFile(path.join(__dirname, 'public', 'flights.html')));
app.get('/prices', (req, res) => res.sendFile(path.join(__dirname, 'public', 'prices.html')));
app.get('/deals', (req, res) => res.sendFile(path.join(__dirname, 'public', 'deals.html')));
app.get('/fleet', (req, res) => res.sendFile(path.join(__dirname, 'public', 'fleet.html')));

const FlightSchema = new mongoose.Schema({
  flightNumber: { type: String, required: true },
  destination: { type: String, required: true },
  origin: { type: String, default: 'DEL' },
  airline: { type: String, default: 'Watchlist Corridor' },
  status: { type: String, default: 'Watchlist' },
  departureTime: { type: String, default: null },
  arrivalTime: { type: String, default: null },
  terminal: { type: String, default: null },
  gate: { type: String, default: null },
  notes: { type: String, default: '' },
  timestamp: { type: Date, default: Date.now }
});

const Flight = mongoose.model('Flight', FlightSchema);
flightStore.setMongoModel(Flight);

app.get('/api/flights', (req, res) => {
  try {
    res.json(flightStore.getAllFlights(req.query));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Enriched single-flight telemetry (includes free Planespotters photo + AviationWeather METAR)
app.get('/api/flights/:id/telemetry', async (req, res) => {
  try {
    const flight = await flightStore.getEnrichedFlightById(req.params.id);
    if (!flight) return res.status(404).json({ error: 'Flight not found.' });
    res.json(flight);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/flights/:id', async (req, res) => {
  try {
    const flight = await flightStore.getEnrichedFlightById(req.params.id);
    if (!flight) return res.status(404).json({ error: 'Flight not found.' });
    res.json(flight);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/search', async (req, res) => {
  try {
    res.json(await flightStore.searchCorridor(req.query));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/airports', (req, res) => {
  res.json(Object.values(AIRPORTS));
});

app.get('/api/weather/:icao', async (req, res) => {
  try {
    const metar = await enrichmentService.getWeatherForIcao(req.params.icao);
    if (!metar) return res.status(404).json({ error: 'Weather unavailable.' });
    res.json(metar);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/prices/trends', async (req, res) => {
  try {
    const { flightId, origin, destination, cabin, tripType } = req.query;
    res.json(await flightStore.getPriceTrends({ flightId, origin, destination, cabin, tripType }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/deals', (req, res) => {
  try {
    res.json(flightStore.getDeals());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/recommendations', (req, res) => {
  try {
    res.json(flightStore.getRecommendations());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/fleet/summary', (req, res) => {
  try {
    res.json(flightStore.getFleetSummary());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/stats', (req, res) => {
  try {
    res.json(flightStore.getStats());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create Watchlist Entry
app.post('/api/flights', async (req, res) => {
  try {
    if (!req.body.flightNumber || !req.body.destination) {
      return res.status(400).json({ error: 'flightNumber and destination are required.' });
    }

    let created = flightStore.addFlight(req.body);

    if (flightStore.isMongoConnected) {
      try {
        const doc = new Flight({
          flightNumber: created.flightNumber,
          destination: created.destination.code,
          origin: created.origin.code,
          airline: created.airline,
          status: created.status,
          departureTime: created.departureTime,
          arrivalTime: created.arrivalTime,
          terminal: created.terminal,
          gate: created.gate,
          notes: created.notes
        });
        const saved = await doc.save();
        created.id = String(saved._id);
        created._id = String(saved._id);
      } catch (dbErr) {
        console.warn('⚠️ [DB Warning] Could not save to MongoDB:', dbErr.message);
      }
    }

    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Edit Watchlist Entry (PUT)
app.put('/api/flights/:id', async (req, res) => {
  try {
    const updated = flightStore.updateFlight(req.params.id, req.body || {});
    if (!updated) {
      return res.status(404).json({ error: 'Watchlist record not found (live ADS-B feeds are read-only).' });
    }

    if (flightStore.isMongoConnected) {
      try {
        await Flight.findByIdAndUpdate(req.params.id, {
          flightNumber: updated.flightNumber,
          origin: updated.origin.code,
          destination: updated.destination.code,
          airline: updated.airline,
          status: updated.status,
          departureTime: updated.departureTime,
          arrivalTime: updated.arrivalTime,
          terminal: updated.terminal,
          gate: updated.gate,
          notes: updated.notes
        });
      } catch (e) {}
    }

    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Delete Watchlist Entry
app.delete('/api/flights/:id', async (req, res) => {
  try {
    const deleted = flightStore.deleteFlight(req.params.id);
    if (flightStore.isMongoConnected) {
      try {
        await Flight.findByIdAndDelete(req.params.id);
      } catch (e) {}
    }
    if (!deleted) {
      return res.status(404).json({ error: 'Target watchlist record not found.' });
    }
    res.json({ message: 'Watchlist entry removed.', target: deleted });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
const CONNECTION_LINK = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/aerotrackSystem';

const server = app.listen(PORT, () => {
  console.log(`✈️ [Active] AeroTrack operational at http://localhost:${PORT}`);
});

mongoose
  .connect(CONNECTION_LINK, { serverSelectionTimeoutMS: 2500 })
  .then(async () => {
    await flightStore.setMongoStatus(true);
    console.log('⚡ [Success] MongoDB connected & synchronized.');
  })
  .catch((err) => {
    flightStore.setMongoStatus(false);
    console.log(`ℹ️ [Notice] Operating with Live ADS-B & Memory Store (MongoDB offline: ${err.message})`);
  });

module.exports = { app, server };
