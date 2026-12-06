// AeroTrack Master Application Controller
// Fully operational controllers for Live ADS-B Radar, Corridor Search, Price Intel, Special Fares, and Fleet & Watchlist

class AeroApp {
  constructor() {
    this.flights = [];
    this.selectedFlight = null;
    this.deals = [];
    this.recommendations = null;
    this.stats = null;
    this.fleetSummary = null;

    this.selectedFlightId = sessionStorage.getItem('aerotrack_selected_flight') || null;
    this.standaloneStore = window.AeroStandaloneStore ? new window.AeroStandaloneStore() : null;
    this.isStandaloneMode = false;

    this.activeDrawer = 'none';
    this.radar = null;
    this.priceTracker = null;
    this.pollInterval = null;
    this.dealsCategory = 'all';

    this.filters = {
      flightType: 'all',
      search: '',
      verifiedOnly: false
    };

    this.searchState = {
      origin: 'DEL',
      destination: 'BOM',
      departDate: '',
      returnDate: '',
      tripType: 'oneway',
      cabin: '1-economy',
      fareType: 'regular',
      sortBy: 'cheapest',
      activeLeg: 'outbound',
      stopsFilter: 'all',
      timeFilter: 'all',
      minConvenience: 0,
      digiYatraOnly: false,
      selectedAirlines: null
    };

    this.lastSearchData = null;
    this.lastPriceData = null;
  }

  async init() {
    if (window.AeroRadarEngine && document.getElementById('flight-radar-map')) {
      this.radar = new window.AeroRadarEngine();
      this.radar.init('flight-radar-map');
      this.radar.onFocusChange = (info) => this.updateRadarFocusHUD(info);
    }

    this.setupTopCommandBar();
    this.setupKeyboardShortcuts();

    await this.testApiConnection();

    await Promise.all([
      this.loadFlights(),
      this.loadStats(),
      this.loadDeals(),
      this.loadRecommendations(),
      this.loadFleetSummary()
    ]);

    const urlParams = new URLSearchParams(window.location.search);
    const targetFlightId = urlParams.get('flightId');
    const targetOrigin = urlParams.get('origin');
    const targetDest = urlParams.get('destination');

    if (targetOrigin && targetDest && this.radar) {
      this.radar.setCorridorFilter(targetOrigin, targetDest);
    }

    if (targetFlightId) {
      const match = this.flights.find((f) => f.id === targetFlightId);
      if (match) {
        this.selectFlight(match.id);
      } else if (this.radar) {
        this.showNotOperationalDialog({
          title: 'Flight Not Operational',
          flightQuery: targetFlightId,
          message: `Flight "${targetFlightId}" is not currently active or airborne in live ADS-B radar coverage.`
        });
      }
    } else if (this.selectedFlightId) {
      const match = this.flights.find((f) => f.id === this.selectedFlightId);
      if (match) this.selectFlight(match.id);
    }

    if (document.getElementById('skyscanner-search-form')) {
      this.setupCorridorSearchPortal();
    }
    if (document.getElementById('priceTrendCanvas')) {
      this.initPriceIntelPage();
    }
    if (document.getElementById('deals-coupons-grid')) {
      this.renderDealsPage();
    }
    if (document.getElementById('fleet-table-body')) {
      this.setupFleetPage();
    }

    if (this.radar || document.getElementById('fleet-table-body') || document.getElementById('fr24-airborne-count')) {
      this.startPolling();
    }
  }

  async testApiConnection() {
    try {
      const res = await fetch('/api/stats', { signal: AbortSignal.timeout(2000) });
      if (!res.ok) throw new Error('API unavailable');
      this.isStandaloneMode = false;
    } catch (e) {
      this.isStandaloneMode = true;
    }
  }

  async apiGet(endpoint, params = {}) {
    if (this.isStandaloneMode && this.standaloneStore) {
      if (endpoint === '/api/flights') return this.standaloneStore.getAllFlights(params);
      if (endpoint === '/api/deals') return this.standaloneStore.getDeals();
      if (endpoint === '/api/recommendations') return this.standaloneStore.getRecommendations();
      if (endpoint === '/api/stats') return this.standaloneStore.getStats();
      if (endpoint === '/api/prices/trends') return this.standaloneStore.getPriceTrends(params.origin, params.destination);
      return null;
    }

    const cleanParams = {};
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') cleanParams[k] = v;
    });
    const query = new URLSearchParams(cleanParams).toString();
    const url = query ? `${endpoint}?${query}` : endpoint;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async apiPost(endpoint, data) {
    if (this.isStandaloneMode && this.standaloneStore) {
      if (endpoint === '/api/flights') return this.standaloneStore.addFlight(data);
      return { ok: false };
    }
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
    return json;
  }

  async apiPut(endpoint, data) {
    const res = await fetch(endpoint, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
    return json;
  }

  async apiDelete(endpoint) {
    if (this.isStandaloneMode && this.standaloneStore) {
      return this.standaloneStore.deleteFlight(endpoint.split('/').pop());
    }
    const res = await fetch(endpoint, { method: 'DELETE' });
    return res.json();
  }

  /* ========================================================================
     Live Polling
     ======================================================================== */
  async loadFlights() {
    try {
      const data = await this.apiGet('/api/flights', this.filters);
      this.flights = Array.isArray(data) ? data : [];

      if (this.radar) {
        this.radar.renderFlights(this.flights, (f) => this.selectFlight(f.id));
      }

      this.renderBottomDock();

      if (this.selectedFlight) {
        const updated = this.flights.find((f) => f.id === this.selectedFlight.id);
        if (updated) {
          this.selectedFlight = {
            ...updated,
            photo: updated.photo || this.selectedFlight.photo,
            originWeather: this.selectedFlight.originWeather,
            destinationWeather: this.selectedFlight.destinationWeather
          };
          this.renderAircraftInspector();
        }
      }

      if (this.activeDrawer === 'roster') this.renderRosterDrawer();
      if (document.getElementById('fleet-table-body')) {
        this.renderWatchlistSection();
        this.renderFleetTable();
      }
    } catch (e) {}
  }

  async loadStats() {
    try {
      this.stats = await this.apiGet('/api/stats');
      const elAir = document.getElementById('fr24-airborne-count');
      if (elAir && this.stats) {
        elAir.textContent = this.stats.isGenuineLiveData
          ? `${this.stats.totalTracked} Live ADS-B • ${this.stats.verifiedRoutes} Routes`
          : (this.isStandaloneMode ? 'Offline Preview' : 'Syncing ADS-B...');
      }
      this.renderFleetStats();
    } catch (e) {}
  }

  async loadDeals() {
    try {
      this.deals = (await this.apiGet('/api/deals')) || [];
      if (document.getElementById('deals-coupons-grid')) this.renderDealsPage();
    } catch (e) {}
  }

  async loadRecommendations() {
    try {
      this.recommendations = await this.apiGet('/api/recommendations');
      if (document.getElementById('recommendations-grid')) this.renderDealsPage();
    } catch (e) {}
  }

  async loadFleetSummary() {
    if (!document.getElementById('fleet-top-airlines') || this.isStandaloneMode) return;
    try {
      this.fleetSummary = await this.apiGet('/api/fleet/summary');
      this.renderFleetBreakdown();
    } catch (e) {}
  }

  startPolling() {
    if (this.pollInterval) clearInterval(this.pollInterval);
    this.pollInterval = setInterval(async () => {
      await this.loadFlights();
      await this.loadStats();
      if (document.getElementById('fleet-top-airlines')) {
        await this.loadFleetSummary();
      }
    }, 4000);
  }

  /* ========================================================================
     Radar Command Bar & Inspector
     ======================================================================== */
  setupTopCommandBar() {
    const searchInput = document.getElementById('global-flight-search');
    if (searchInput) {
      let searchAlertTimer = null;
      searchInput.addEventListener('input', (e) => {
        const val = e.target.value;
        this.filters.search = val;
        if (searchAlertTimer) clearTimeout(searchAlertTimer);
        this.loadFlights().then(() => {
          const liveMatches = this.flights.filter((f) => !f.isWatchlist);
          if (this.radar && val.trim().length >= 3 && liveMatches.length === 0) {
            searchAlertTimer = setTimeout(() => {
              const latest = this.flights.filter((f) => !f.isWatchlist);
              if (searchInput.value.trim() === val.trim() && latest.length === 0) {
                this.showNotOperationalDialog({
                  title: 'Flight Not Operational',
                  flightQuery: val.trim(),
                  message: `Flight "${val.trim().toUpperCase()}" is not running currently in live airspace.`
                });
              }
            }, 650);
          }
        });
        if (this.radar && val.trim() && this.activeDrawer !== 'roster') {
          this.openDrawer('roster');
        }
      });

      searchInput.addEventListener('keydown', async (e) => {
        if (e.key === 'Enter' && this.radar) {
          e.preventDefault();
          const q = searchInput.value.trim();
          await this.loadFlights();
          const liveMatches = this.flights.filter((f) => !f.isWatchlist);
          if (liveMatches.length > 0) {
            this.selectFlight(liveMatches[0].id);
            this.closeAllDrawers();
          } else if (q) {
            this.showNotOperationalDialog({
              title: 'Flight Not Operational',
              flightQuery: q,
              message: `Flight "${q.toUpperCase()}" is not running currently in live airspace.`
            });
          }
        }
      });
    }

    const audioBtn = document.getElementById('fr24-audio-toggle');
    if (audioBtn) {
      this.updateAudioButtonState(audioBtn);
      audioBtn.addEventListener('click', () => {
        if (window.aeroAudio) {
          window.aeroAudio.toggleMute();
          this.updateAudioButtonState(audioBtn);
        }
      });
    }

    if (this.radar) {
      this.radar.onCameraLockChange = (isLocked) => {
        const btn = document.getElementById('btn-toggle-camera-lock');
        if (btn) {
          btn.textContent = isLocked ? 'Follow: ON' : 'Follow: OFF';
          btn.style.borderColor = isLocked ? '#f5c518' : 'rgba(255,255,255,0.2)';
        }
      };
    }
  }

  updateAudioButtonState(btn) {
    if (!window.aeroAudio) return;
    btn.textContent = window.aeroAudio.isMuted ? '🔇' : '🔊';
    btn.style.opacity = window.aeroAudio.isMuted ? '0.5' : '1';
  }

  setLayer(layerName) {
    if (!this.radar) return;
    this.radar.setMapLayer(layerName);
    document.querySelectorAll('.fr24-layer-switcher .layer-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.layer === layerName);
    });
  }

  toggleCameraLock() {
    if (!this.radar) return;
    this.radar.setCameraLock(!this.radar.cameraLock);
  }

  toggleVerifiedOnlyFilter(forcedVal) {
    const next = typeof forcedVal === 'boolean' ? forcedVal : !this.filters.verifiedOnly;
    this.filters.verifiedOnly = next;
    const cb = document.getElementById('drawer-verified-only');
    if (cb) cb.checked = next;
    if (this.radar) this.radar.verifiedOnly = next;
    this.loadFlights();
  }

  showAllAirspace() {
    this.filters.verifiedOnly = false;
    if (this.radar) {
      this.radar.showAllAirspace();
      this.loadFlights();
    }
  }

  updateRadarFocusHUD(info) {
    const banner = document.getElementById('radar-focus-banner');
    if (!banner) return;

    const btnVerClass = info.verifiedOnly ? 'active' : '';
    const verBtnLabel = info.verifiedOnly ? 'All Aircraft' : `Verified Routes (${info.verifiedCount})`;

    if (info.mode === 'corridor' && info.corridor) {
      banner.className = 'radar-focus-banner';
      banner.innerHTML = `
        <div class="focus-banner-left">
          <span class="focus-pulse-dot"></span>
          <span class="focus-title">Corridor: <strong style="color: #f5c518;">${info.corridor.origin} ➔ ${info.corridor.destination}</strong> • ${info.suitableCount} airborne</span>
        </div>
        <button type="button" class="btn-focus-toggle" onclick="window.aeroApp.showAllAirspace()">Show All (${info.totalAirspaceCount})</button>
      `;
    } else {
      banner.className = 'radar-focus-banner all-airspace';
      banner.innerHTML = `
        <div class="focus-banner-left">
          <span class="focus-pulse-dot amber"></span>
          <span class="focus-title"><strong>${info.totalAirspaceCount}</strong> Live Aircraft • ${info.verifiedCount} Verified Routes</span>
        </div>
        <div style="display:flex; gap:8px; align-items:center;">
          <button type="button" class="btn-focus-toggle ${btnVerClass}" onclick="window.aeroApp.toggleVerifiedOnlyFilter()">${verBtnLabel}</button>
          <button type="button" class="btn-focus-toggle" onclick="window.aeroApp.openDrawer('roster')">Traffic List</button>
        </div>
      `;
    }
  }

  async selectFlight(flightId) {
    const flight = this.flights.find((f) => f.id === flightId);
    if (!flight) return;

    this.selectedFlightId = flightId;
    this.selectedFlight = flight;
    sessionStorage.setItem('aerotrack_selected_flight', flightId);

    if (window.aeroAudio) window.aeroAudio.playClick();
    if (this.radar) this.radar.focusFlight(flight);

    this.openAircraftPanel();
    this.renderAircraftInspector();
    this.renderBottomDock();

    if (!this.isStandaloneMode) {
      try {
        const enriched = await this.apiGet(`/api/flights/${encodeURIComponent(flightId)}/telemetry`);
        if (enriched && this.selectedFlight?.id === flightId) {
          this.selectedFlight = enriched;
          this.renderAircraftInspector();
        }
      } catch (e) {}
    }
  }

  openAircraftPanel() {
    document.getElementById('fr24-aircraft-panel')?.classList.add('active');
  }

  closeAircraftPanel() {
    document.getElementById('fr24-aircraft-panel')?.classList.remove('active');
  }

  async saveSelectedFlightToWatchlist() {
    const f = this.selectedFlight;
    if (!f) return;
    try {
      await this.apiPost('/api/flights', {
        flightNumber: f.flightNumber || f.callsign,
        airline: f.airline,
        origin: f.origin?.code || 'DEL',
        destination: f.destination?.code || 'BOM',
        departureTime: f.departureTime || '',
        arrivalTime: f.arrivalTime || '',
        status: f.status || 'Watchlist'
      });
      this.showToast(`Saved ${f.flightNumber} to Watchlist.`);
    } catch (err) {
      this.showToast(`Could not save: ${err.message}`);
    }
  }

  renderAircraftInspector() {
    const flight = this.selectedFlight;
    if (!flight) return;

    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    set('insp-flight-num', flight.callsign || flight.flightNumber || 'UNIDENTIFIED');

    const csChip = document.getElementById('insp-callsign-chip');
    if (csChip) {
      if (flight.flightNumber && flight.flightNumber !== flight.callsign) {
        csChip.textContent = flight.flightNumber;
        csChip.style.display = 'inline-block';
      } else {
        csChip.style.display = 'none';
      }
    }

    const acChip = document.getElementById('insp-actype-chip');
    if (acChip) {
      if (flight.aircraftTypeCode) {
        acChip.textContent = flight.aircraftTypeCode;
        acChip.style.display = 'inline-block';
      } else {
        acChip.style.display = 'none';
      }
    }

    set('insp-airline', flight.airline || 'Operator');

    const photoBox = document.getElementById('insp-photo-box');
    if (photoBox) {
      if (flight.photo?.src) {
        photoBox.innerHTML = `
          <img src="${flight.photo.src}" alt="${flight.aircraft} ${flight.registration || ''}" />
          <div class="fr24-photo-credit">
            <span>© ${flight.photo.photographer || 'Planespotters.net'}</span>
            <a href="${flight.photo.link}" target="_blank" rel="noopener noreferrer" style="color:#f5c518; text-decoration:none;">View Photo ↗</a>
          </div>
        `;
      } else {
        photoBox.innerHTML = `
          <div class="fr24-photo-empty">
            <span style="color:#cbd5e1; font-weight:600;">${flight.aircraft || 'Commercial Aircraft'}</span>
            <span>${flight.registration ? `Tail ${flight.registration}` : 'Awaiting airframe photo'}</span>
          </div>
        `;
      }
    }

    if (flight.routeVerified && flight.origin && flight.destination) {
      set('insp-orig-code', flight.origin.code);
      set('insp-orig-city', flight.origin.city || flight.origin.code);
      set('insp-dest-code', flight.destination.code);
      set('insp-dest-city', flight.destination.city || flight.destination.code);

      set('insp-dep-time', flight.departureTime ? `${flight.departureTime} IST` : 'On Ground');
      set('insp-arr-time', flight.arrivalTime ? `${flight.arrivalTime} IST` : '—');

      const pct = Math.round((flight.progress || 0) * 100);
      const fill = document.getElementById('insp-progress-fill');
      if (fill) fill.style.width = `${pct}%`;

      set('insp-progress-left', flight.distanceFlownKm != null ? `${flight.distanceFlownKm} km, ${flight.elapsedStr || '00:00'} ago` : '—');
      set('insp-progress-right', flight.distanceRemainingKm != null && flight.remainingStr ? `${flight.distanceRemainingKm} km, in ${flight.remainingStr}` : '—');
    } else {
      set('insp-orig-code', 'ADS-B');
      set('insp-orig-city', 'Route Unfiled');
      set('insp-dest-code', 'LIVE');
      set('insp-dest-city', 'Track Only');
      set('insp-dep-time', '—');
      set('insp-arr-time', '—');
      const fill = document.getElementById('insp-progress-fill');
      if (fill) fill.style.width = '0%';
      set('insp-progress-left', `${flight.currentLat?.toFixed(2)}°, ${flight.currentLon?.toFixed(2)}°`);
      set('insp-progress-right', 'No guessed route');
    }

    set('insp-altitude', `${(flight.altitude || 0).toLocaleString()} ft`);
    set('insp-speed', `${flight.speed || 0} kts`);
    set('insp-aircraft', flight.aircraft || '—');
    set('insp-reg', flight.registration || '—');
    set('insp-vspeed', `${flight.verticalRate > 0 ? '+' : ''}${flight.verticalRate || 0} fpm`);
    set('insp-heading', `${flight.heading ?? 0}°`);
    set('insp-squawk', flight.squawk || '—');
    set('insp-icao24', flight.icao24 ? flight.icao24.toUpperCase() : 'WATCH');

    const wxBox = document.getElementById('insp-weather-strip');
    if (wxBox) {
      const lines = [];
      if (flight.originWeather) {
        const w = flight.originWeather;
        lines.push(`<div><strong>${flight.origin?.code || w.icao} Weather:</strong> ${w.tempC ?? '—'}°C • Wind ${w.windDir ?? '—'}°/${w.windKts ?? '—'}kt • ${w.flightCategory || 'METAR'}</div>`);
      }
      if (flight.destinationWeather) {
        const w = flight.destinationWeather;
        lines.push(`<div><strong>${flight.destination?.code || w.icao} Weather:</strong> ${w.tempC ?? '—'}°C • Wind ${w.windDir ?? '—'}°/${w.windKts ?? '—'}kt • ${w.flightCategory || 'METAR'}</div>`);
      }
      wxBox.innerHTML = lines.join('');
      wxBox.style.display = lines.length > 0 ? 'flex' : 'none';
    }

    const fr24Btn = document.getElementById('btn-verify-fr24');
    if (fr24Btn) fr24Btn.href = flight.verifyLinks?.flightradar24 || 'https://www.flightradar24.com';

    const searchBtn = document.getElementById('btn-search-corridor');
    if (searchBtn) {
      searchBtn.textContent =
        flight.routeVerified && flight.origin && flight.destination
          ? `Compare ${flight.origin.code} ➔ ${flight.destination.code} Fares`
          : 'Open Flight Search';
    }
  }

  searchSelectedCorridor() {
    if (this.selectedFlight?.routeVerified && this.selectedFlight.origin && this.selectedFlight.destination) {
      window.location.href = `flights.html?origin=${encodeURIComponent(this.selectedFlight.origin.code)}&destination=${encodeURIComponent(this.selectedFlight.destination.code)}`;
    } else {
      window.location.href = 'flights.html';
    }
  }

  openDrawer(drawerId) {
    this.activeDrawer = drawerId;
    document.querySelectorAll('.fr24-drawer').forEach((d) => d.classList.remove('active'));
    document.getElementById(`drawer-${drawerId}`)?.classList.add('active');
    document.getElementById('fr24-drawer-backdrop')?.classList.add('active');
    if (drawerId === 'roster') this.initRosterDrawer();
  }

  closeAllDrawers() {
    this.activeDrawer = 'none';
    document.querySelectorAll('.fr24-drawer').forEach((d) => d.classList.remove('active'));
    document.getElementById('fr24-drawer-backdrop')?.classList.remove('active');
  }

  initRosterDrawer() {
    document.querySelectorAll('.sector-pill-btn').forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll('.sector-pill-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.filters.flightType = btn.dataset.type;
        this.loadFlights();
      };
    });
    this.renderRosterDrawer();
  }

  renderRosterDrawer() {
    const container = document.getElementById('roster-cards-container');
    if (!container || document.getElementById('skyscanner-search-form')) return;

    const liveRoster = this.flights.filter((f) => !f.isWatchlist);
    const countEl = document.getElementById('drawer-live-count');
    if (countEl) countEl.textContent = `${liveRoster.length} tracked`;

    if (liveRoster.length === 0 && this.filters.search?.trim()) {
      container.innerHTML = `
        <div class="avionics-tile" style="border-color:#ef4444; background:rgba(239,68,68,0.12); text-align:center; padding:18px;">
          <div style="font-weight:800; color:#fca5a5; font-size:14px; margin-bottom:6px;">Flight Not Operational</div>
          <div style="font-size:12px; color:#cbd5e1; margin-bottom:10px;">"${this.filters.search.trim().toUpperCase()}" is not running currently in live radar coverage.</div>
          <button type="button" class="btn-focus-toggle" onclick="const i=document.getElementById('global-flight-search'); if(i){i.value=''; window.aeroApp.filters.search=''; window.aeroApp.loadFlights();}">Clear Search</button>
        </div>
      `;
      return;
    }

    container.innerHTML = liveRoster
      .slice(0, 60)
      .map((f) => {
        const isSelected = f.id === this.selectedFlight?.id;
        const routeLabel = f.routeVerified && f.origin && f.destination ? `${f.origin.code} ➔ ${f.destination.code}` : 'ADS-B Track';
        return `
          <div class="avionics-tile" style="cursor:pointer; ${isSelected ? 'border-color:#f5c518;' : ''}" onclick="window.aeroApp.selectFlight('${f.id}'); window.aeroApp.closeAllDrawers();">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <div>
                <div style="font-weight:700; color:#fff;">${f.flightNumber} <span style="font-size:11px; color:#94a3b8;">${f.registration || ''}</span></div>
                <div style="font-size:11.5px; color:#94a3b8;">${f.airline}</div>
              </div>
              <div style="text-align:right;">
                <div style="font-family:var(--font-mono); font-size:12px; font-weight:700; color:${f.routeVerified ? '#34d399' : '#94a3b8'};">${routeLabel}</div>
                <div style="font-size:10.5px; font-family:var(--font-mono); color:#64748b;">${(f.altitude || 0).toLocaleString()} ft • ${f.speed || 0} kts</div>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  renderBottomDock() {
    const container = document.getElementById('fr24-bottom-dock');
    if (!container) return;

    const liveOnly = this.flights.filter((f) => !f.isWatchlist);
    const verified = liveOnly.filter((f) => f.routeVerified).slice(0, 12);
    const list = verified.length > 0 ? verified : liveOnly.slice(0, 10);

    container.innerHTML = list
      .map((f) => {
        const isSel = f.id === this.selectedFlight?.id;
        const route = f.routeVerified && f.origin && f.destination ? `${f.origin.code} ➔ ${f.destination.code}` : `${(f.altitude || 0).toLocaleString()} ft`;
        return `
          <button type="button" class="fr24-dock-chip ${isSel ? 'active' : ''}" onclick="window.aeroApp.selectFlight('${f.id}')">
            <span style="font-weight:700; font-size:13px;">${f.flightNumber}</span>
            <span style="font-size:11px; color:#94a3b8;">${route}</span>
          </button>
        `;
      })
      .join('');
  }

  /* ========================================================================
     Flight Search (Live Google Flights Schedules & Prices + MakeMyTrip/Skyscanner UI)
     ======================================================================== */
  getIstTodayIso() {
    const now = new Date();
    const ist = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    return `${ist.getFullYear()}-${String(ist.getMonth() + 1).padStart(2, '0')}-${String(ist.getDate()).padStart(2, '0')}`;
  }

  addDaysToIso(isoDate, delta) {
    const d = new Date(`${isoDate}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + delta);
    return d.toISOString().slice(0, 10);
  }

  syncDepartReturnConstraints(snapReturnToNextDay = false) {
    const departInput = document.getElementById('search-date-depart');
    const returnInput = document.getElementById('search-date-return');
    if (!departInput) return;

    const todayIso = this.getIstTodayIso();
    departInput.min = todayIso;
    if (!departInput.value || departInput.value < todayIso) {
      departInput.value = this.addDaysToIso(todayIso, 1);
    }

    if (returnInput) {
      const nextDayFromDepart = this.addDaysToIso(departInput.value, 1);
      returnInput.min = nextDayFromDepart;
      if (snapReturnToNextDay || !returnInput.value || returnInput.value < nextDayFromDepart) {
        returnInput.value = nextDayFromDepart;
      }
    }

    this.searchState.departDate = departInput.value;
    if (returnInput) this.searchState.returnDate = returnInput.value;
  }

  setupCorridorSearchPortal() {
    const form = document.getElementById('skyscanner-search-form');
    if (!form) return;

    const departInput = document.getElementById('search-date-depart');
    const retInput = document.getElementById('search-date-return');
    const originSel = document.getElementById('search-origin');
    const destSel = document.getElementById('search-destination');
    const cabinSel = document.getElementById('search-cabin-class');

    this.syncDepartReturnConstraints(true);

    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('origin') && originSel) originSel.value = urlParams.get('origin').toUpperCase();
    if (urlParams.get('destination') && destSel) destSel.value = urlParams.get('destination').toUpperCase();
    if (urlParams.get('fareType')) {
      this.searchState.fareType = urlParams.get('fareType');
      document.querySelectorAll('.mmt-fare-chip').forEach((b) => {
        b.classList.toggle('active', b.dataset.fare === this.searchState.fareType);
      });
    }

    if (originSel) originSel.addEventListener('change', () => { this.searchState.selectedAirlines = null; this.executeCorridorSearch(); });
    if (destSel) destSel.addEventListener('change', () => { this.searchState.selectedAirlines = null; this.executeCorridorSearch(); });
    if (departInput) {
      departInput.addEventListener('change', () => {
        // Always set return date to strict next day of From date whenever From date changes
        this.syncDepartReturnConstraints(true);
        this.executeCorridorSearch();
      });
    }
    if (retInput) {
      retInput.addEventListener('change', () => {
        this.syncDepartReturnConstraints(false);
        if (this.searchState.tripType === 'round') this.executeCorridorSearch();
      });
    }
    if (cabinSel) cabinSel.addEventListener('change', () => this.executeCorridorSearch());

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.syncDepartReturnConstraints(false);
      this.executeCorridorSearch();
    });

    this.recalcBoardingPolicy();
    this.executeCorridorSearch();
  }

  setTripType(type) {
    this.searchState.tripType = type;
    this.searchState.activeLeg = 'outbound';
    document.getElementById('pill-trip-oneway')?.classList.toggle('active', type === 'oneway');
    document.getElementById('pill-trip-round')?.classList.toggle('active', type === 'round');
    const retGroup = document.getElementById('group-date-return');
    const retInput = document.getElementById('search-date-return');
    if (retGroup) retGroup.style.opacity = type === 'round' ? '1' : '0.45';
    if (retInput) retInput.disabled = type !== 'round';
    this.syncDepartReturnConstraints(false);
    this.executeCorridorSearch();
  }

  setActiveTripLeg(leg) {
    this.searchState.activeLeg = leg;
    this.searchState.selectedAirlines = null;
    document.getElementById('btn-leg-outbound')?.classList.toggle('active', leg === 'outbound');
    document.getElementById('btn-leg-return')?.classList.toggle('active', leg === 'return');
    this.renderAirlinesSidebar(this.lastSearchData);
    this.renderFlightCards();
  }

  setFareType(fareType) {
    this.searchState.fareType = fareType;
    document.querySelectorAll('.mmt-fare-chip').forEach((b) => {
      b.classList.toggle('active', b.dataset.fare === fareType);
    });
    this.renderFlightCards();
  }

  setTravelSort(sortBy) {
    this.searchState.sortBy = sortBy;
    ['best', 'cheapest', 'fastest'].forEach((k) => {
      document.getElementById(`sort-tab-${k}`)?.classList.toggle('active', k === sortBy);
    });
    this.renderFlightCards();
  }

  swapOriginDestination() {
    const originSel = document.getElementById('search-origin');
    const destSel = document.getElementById('search-destination');
    if (!originSel || !destSel) return;
    const tmp = originSel.value;
    originSel.value = destSel.value;
    destSel.value = tmp;
    this.searchState.selectedAirlines = null;
    this.executeCorridorSearch();
  }

  selectSearchDate(isoDate, returnIsoDate) {
    const departInput = document.getElementById('search-date-depart');
    const retInput = document.getElementById('search-date-return');
    if (departInput) departInput.value = isoDate;
    if (retInput && returnIsoDate && this.searchState.tripType === 'round') {
      retInput.value = returnIsoDate;
    }
    this.syncDepartReturnConstraints();
    this.executeCorridorSearch();
  }

  recalcBoardingPolicy() {
    const input = document.getElementById('boarding-calc-dep-time');
    const textEl = document.getElementById('desktop-hud-countdown-text');
    if (!input || !textEl) return;

    const [hStr, mStr] = (input.value || '09:00').split(':');
    const depMins = Number(hStr) * 60 + Number(mStr);
    const fmt = (total) => {
      const mNorm = ((total % 1440) + 1440) % 1440;
      let h = Math.floor(mNorm / 60);
      const m = mNorm % 60;
      const ampm = h >= 12 ? 'PM' : 'AM';
      h = h % 12 || 12;
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ampm}`;
    };

    textEl.innerHTML = `
      <div>Bag drop closes: <strong>${fmt(depMins - 60)}</strong></div>
      <div>Boarding opens: <strong>${fmt(depMins - 45)}</strong></div>
      <div>Gate closes: <strong style="color:#dc2626;">${fmt(depMins - 20)}</strong></div>
    `;
  }

  onTravelFilterChange() {
    const stopsSel = document.getElementById('filter-stops-select');
    const timeSel = document.getElementById('filter-time-select');
    const slider = document.getElementById('filter-min-conv');
    const label = document.getElementById('filter-conv-label');

    if (stopsSel) this.searchState.stopsFilter = stopsSel.value;
    if (timeSel) this.searchState.timeFilter = timeSel.value;
    if (slider) {
      this.searchState.minConvenience = Number(slider.value);
      if (label) label.textContent = Number(slider.value) === 0 ? 'All (0+)' : `${slider.value}+`;
    }
    this.searchState.digiYatraOnly = Boolean(document.getElementById('filter-digiyatra-only')?.checked);

    const checkboxes = Array.from(document.querySelectorAll('.airline-filter-cb'));
    const checkedAirlines = checkboxes.filter((c) => c.checked).map((c) => c.value);
    this.searchState.selectedAirlines = checkboxes.length > 0 && checkedAirlines.length < checkboxes.length ? checkedAirlines : null;

    if (this.lastSearchData) {
      this.renderDateStrip(this.lastSearchData);
      this.renderAirlinesSidebar(this.lastSearchData);
    }
    this.renderFlightCards();
  }

  resetSearchFilters() {
    this.searchState.stopsFilter = 'all';
    this.searchState.timeFilter = 'all';
    this.searchState.minConvenience = 0;
    this.searchState.digiYatraOnly = false;
    this.searchState.selectedAirlines = null;

    const stopsSel = document.getElementById('filter-stops-select');
    const timeSel = document.getElementById('filter-time-select');
    const slider = document.getElementById('filter-min-conv');
    const label = document.getElementById('filter-conv-label');
    const dy = document.getElementById('filter-digiyatra-only');
    if (stopsSel) stopsSel.value = 'all';
    if (timeSel) timeSel.value = 'all';
    if (slider) slider.value = 0;
    if (label) label.textContent = 'All (0+)';
    if (dy) dy.checked = false;
    document.querySelectorAll('.airline-filter-cb').forEach((c) => { c.checked = true; });
    if (this.lastSearchData) {
      this.renderDateStrip(this.lastSearchData);
      this.renderAirlinesSidebar(this.lastSearchData);
    }
    this.renderFlightCards();
  }

  toggleCarrierDetails(idx) {
    const el = document.getElementById(`flight-details-${idx}`);
    if (el) el.style.display = el.style.display === 'none' ? 'block' : 'none';
  }

  async saveRealFlightToWatchlist(flightIdx) {
    const list = this.getActiveFlightsPool();
    const f = list[flightIdx];
    if (!f) return;
    try {
      await this.apiPost('/api/flights', {
        flightNumber: f.flightNumber,
        airline: f.airline,
        origin: f.origin?.code || this.searchState.origin,
        destination: f.destination?.code || this.searchState.destination,
        departureTime: f.departureTime,
        arrivalTime: f.arrivalTime,
        status: 'Scheduled'
      });
      this.showToast(`Saved ${f.flightNumber} (${f.departureTime}) to Watchlist.`);
    } catch (err) {
      this.showToast(`Could not save: ${err.message}`);
    }
  }

  async executeCorridorSearch() {
    this.syncDepartReturnConstraints();
    const origin = document.getElementById('search-origin')?.value || 'DEL';
    const destination = document.getElementById('search-destination')?.value || 'BOM';
    const departDate = document.getElementById('search-date-depart')?.value || '';
    const returnDate = this.searchState.tripType === 'round' ? document.getElementById('search-date-return')?.value : '';
    const cabinRaw = document.getElementById('search-cabin-class')?.value || '1-economy';
    const [adultsStr, cabin] = cabinRaw.split('-');

    this.searchState = { ...this.searchState, origin, destination, departDate, returnDate, cabin };

    const container = document.getElementById('roster-cards-container');
    if (container) {
      container.innerHTML = `<div class="travel-card" style="padding:36px; text-align:center; color:#475569;"><strong>Fetching live schedules & fares from Google Flights for ${origin} ➔ ${destination}...</strong><div style="font-size:12px; color:#64748b; margin-top:4px;">Loading 7-day calendar strip & live airport METAR weather</div></div>`;
    }

    try {
      const data = await this.apiGet('/api/search', {
        origin,
        destination,
        departDate,
        returnDate,
        tripType: this.searchState.tripType,
        adults: adultsStr,
        cabin,
        fareType: this.searchState.fareType
      });
      this.lastSearchData = data;
      this.renderCorridorSearchResults(data);
    } catch (err) {
      if (container) {
        container.innerHTML = `<div class="travel-card" style="padding:20px; color:#dc2626;">Could not load live flights (${err.message}).</div>`;
      }
    }
  }

  renderDateStrip(data) {
    const stripEl = document.getElementById('mmt-date-strip');
    if (!stripEl || !Array.isArray(data?.sevenDayStrip)) return;
    const isNonstopMode = this.searchState.stopsFilter === '0';

    stripEl.innerHTML = data.sevenDayStrip
      .map((d) => {
        const isSelected = d.isoDate === data.departDate;
        const retAttr = d.returnIsoDate ? `'${d.returnIsoDate}'` : 'null';
        const cellPrice = isNonstopMode ? (d.nonstopMinPriceInr ?? null) : d.minPriceInr;
        const cellDip = isNonstopMode ? d.isNonstopCheapest : d.isCheapest;
        return `
          <button type="button" class="mmt-date-cell ${isSelected ? 'active' : ''} ${cellDip ? 'dip' : ''}" onclick="window.aeroApp.selectSearchDate('${d.isoDate}', ${retAttr})">
            <div class="mmt-date-day">${d.dayLabel}</div>
            <div class="mmt-date-price">${cellPrice != null ? `₹${cellPrice.toLocaleString('en-IN')}` : '—'}</div>
          </button>
        `;
      })
      .join('');
  }

  renderAirlinesSidebar(data) {
    const airlinesListEl = document.getElementById('filter-airlines-list');
    if (!airlinesListEl || !data) return;

    const legPool = this.searchState.activeLeg === 'return' && data.tripType === 'round'
      ? [...(data.returnFlights || [])]
      : [...(data.flights || [])];
    const scopedPool = this.searchState.stopsFilter === '0'
      ? legPool.filter((f) => f.stops === 0)
      : (this.searchState.stopsFilter === '1' ? legPool.filter((f) => f.stops <= 1) : legPool);

    const counts = new Map();
    scopedPool.forEach((f) => {
      const primary = f.airline.split(' and ')[0].split(',')[0].trim();
      counts.set(primary, (counts.get(primary) || 0) + 1);
    });
    const uniqueAirlines = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const extraCarriers = (data.allRouteAirlines || [])
      .map((a) => a.name)
      .filter((name) => name && !counts.has(name));

    airlinesListEl.innerHTML = `<div style="font-size:12px; font-weight:700; color:#0f172a; margin-bottom:4px;">Airlines (${uniqueAirlines.length})</div>` +
      uniqueAirlines
        .map(([name, count]) => {
          const isChecked = !this.searchState.selectedAirlines || this.searchState.selectedAirlines.includes(name);
          return `
            <label style="display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:12.5px; color:#334155; cursor:pointer;">
              <span style="display:flex; align-items:center; gap:8px;">
                <input type="checkbox" class="airline-filter-cb" value="${name}" ${isChecked ? 'checked' : ''} onchange="window.aeroApp.onTravelFilterChange()" />
                <span>${name}</span>
              </span>
              <span style="font-size:11px; font-family:'JetBrains Mono', monospace; color:#64748b;">${count}</span>
            </label>
          `;
        })
        .join('') +
      (extraCarriers.length && this.searchState.stopsFilter !== '0'
        ? `<div style="font-size:10.5px; color:#64748b; margin-top:4px; line-height:1.4;">Also listed on corridor: ${extraCarriers.join(', ')}</div>`
        : '');
  }

  updateSummaryAndSortMetrics(data, activeFlights) {
    const elHeadPrice = document.getElementById('summary-head-price');
    const elMeta = document.getElementById('summary-meta-text');
    const priced = activeFlights.filter((f) => f.priceInr != null);
    const cheapestInr = priced.length ? Math.min(...priced.map((f) => f.priceInr)) : null;
    const fastestFlight = activeFlights.length
      ? [...activeFlights].sort((a, b) => (a.durationMinutes || 9999) - (b.durationMinutes || 9999))[0]
      : null;
    const bestFlight = activeFlights.length
      ? [...activeFlights].sort((a, b) => {
          const sA = (a.convenienceScore || 0) * 120 - (a.priceInr || 99999) * 0.01 - (a.durationMinutes || 0) * 2;
          const sB = (b.convenienceScore || 0) * 120 - (b.priceInr || 99999) * 0.01 - (b.durationMinutes || 0) * 2;
          return sB - sA;
        })[0]
      : null;

    const modeTag = this.searchState.stopsFilter === '0'
      ? ' • Nonstop'
      : (data.tripType === 'round' && this.searchState.activeLeg === 'outbound' ? ' (Round Trip)' : '');

    if (elHeadPrice) {
      elHeadPrice.textContent = cheapestInr != null
        ? `From ₹${cheapestInr.toLocaleString('en-IN')}${modeTag}`
        : (activeFlights.length === 0 ? 'Not Operational' : 'Check Airline');
    }

    if (elMeta) {
      const dLabel = data.departDate ? new Date(`${data.departDate}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
      const retLabel = data.returnDate ? ` – ${new Date(`${data.returnDate}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}` : '';
      const paxLabel = `${data.adults} Adult${data.adults > 1 ? 's' : ''}, ${data.cabin === 'business' ? 'Business' : 'Economy'}`;
      const scopeWord = this.searchState.stopsFilter === '0' ? 'nonstop itineraries' : 'live itineraries';
      elMeta.textContent = `${dLabel}${retLabel} • ${paxLabel} • ${activeFlights.length} ${scopeWord}${data.distanceKm ? ` • ${data.distanceKm.toLocaleString('en-IN')} km` : ''} • Lowest multi-OTA fares via Google Flights`;
    }

    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('sort-val-best', bestFlight?.priceInr != null ? `₹${bestFlight.priceInr.toLocaleString('en-IN')} • ${bestFlight.convenienceScore || '—'}/100` : (bestFlight ? `${bestFlight.convenienceScore || '—'}/100` : '—'));
    set('sort-val-cheapest', cheapestInr != null ? `₹${cheapestInr.toLocaleString('en-IN')}` : '—');
    set('sort-val-fastest', fastestFlight?.duration || '—');
  }

  renderCorridorSearchResults(data) {
    if (!data) return;

    const elRoute = document.getElementById('summary-route-text');
    if (elRoute) {
      elRoute.textContent = data.tripType === 'round'
        ? `Round Trip: ${data.origin.city} (${data.origin.code}) ↔ ${data.destination.city} (${data.destination.code})`
        : `Flights from ${data.origin.city} (${data.origin.code}) to ${data.destination.city} (${data.destination.code})`;
    }

    // Round Trip Leg Switcher
    const legBar = document.getElementById('round-trip-leg-bar');
    const legNote = document.getElementById('round-trip-leg-note');
    if (legBar) {
      if (data.tripType === 'round') {
        legBar.style.display = 'flex';
        document.getElementById('btn-leg-outbound').textContent = `Outbound: ${data.origin.code} ➔ ${data.destination.code} (${data.flights?.length || 0})`;
        document.getElementById('btn-leg-return').textContent = `Return: ${data.destination.code} ➔ ${data.origin.code} (${data.returnFlights?.length || 0})`;
        if (legNote) legNote.textContent = 'Outbound fares reflect full round-trip total.';
      } else {
        legBar.style.display = 'none';
      }
    }

    this.renderDateStrip(data);

    const otaLinksEl = document.getElementById('ota-links-container');
    if (otaLinksEl && data.verifyLinks) {
      otaLinksEl.innerHTML = `
        <a href="${data.verifyLinks.googleFlights}" target="_blank" rel="noopener noreferrer" class="sky-btn-primary" style="padding:6px 12px; font-size:12px;">Google Flights ↗</a>
        <a href="${data.verifyLinks.makemytrip}" target="_blank" rel="noopener noreferrer" class="sky-btn-outline">MakeMyTrip ↗</a>
        <a href="${data.verifyLinks.goibibo}" target="_blank" rel="noopener noreferrer" class="sky-btn-outline">Goibibo ↗</a>
        <a href="${data.verifyLinks.skyscanner}" target="_blank" rel="noopener noreferrer" class="sky-btn-outline">Skyscanner ↗</a>
      `;
    }

    const wxBox = document.getElementById('search-weather-box');
    if (wxBox) {
      const renderWx = (code, w) => {
        if (!w) return `<div><strong>${code}:</strong> Observation unavailable</div>`;
        const lowVis = w.flightCategory === 'LIFR' || w.flightCategory === 'IFR' || (w.visibilitySm != null && w.visibilitySm < 2);
        const advisory = lowVis ? 'Low visibility — monitor delays' : 'Clear flying weather';
        return `
          <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:8px 10px;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <strong>${code} (${w.icao})</strong>
              <span class="sky-tag ${lowVis ? '' : 'green'}" style="${lowVis ? 'background:#fef3c7; color:#b45309;' : ''}">${w.flightCategory || 'VFR'}</span>
            </div>
            <div style="margin-top:3px; color:#334155;">${w.tempC ?? '—'}°C • Wind ${w.windDir ?? '—'}°/${w.windKts ?? '—'}kt • Vis ${w.visibilitySm ?? '—'} SM</div>
            <div style="margin-top:2px; font-size:11px; color:${lowVis ? '#b45309' : '#059669'};">${advisory}</div>
          </div>
        `;
      };
      wxBox.innerHTML = renderWx(data.origin.code, data.originWeather) + renderWx(data.destination.code, data.destinationWeather);
    }

    this.renderAirlinesSidebar(data);

    const adsbSection = document.getElementById('live-corridor-adsb-section');
    if (adsbSection) {
      const airborne = data.liveAirborneOnRoute || [];
      if (airborne.length > 0) {
        adsbSection.innerHTML = `
          <div class="travel-card" style="padding:14px 18px; border-left:4px solid #059669;">
            <div style="font-size:12px; font-weight:700; color:#047857; margin-bottom:8px;">
              LIVE IN THE AIR RIGHT NOW (${airborne.length} ADS-B Verified on ${data.origin.code} ↔ ${data.destination.code})
            </div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:10px;">
              ${airborne.map((f) => `
                <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px 12px; display:flex; justify-content:space-between; align-items:center; gap:8px;">
                  <div>
                    <div style="font-weight:700; color:#0f172a;">${f.flightNumber} <span style="font-size:11px; color:#0062e3;">${f.origin?.code} ➔ ${f.destination?.code}</span></div>
                    <div style="font-size:11.5px; color:#475569;">${f.airline} • ${f.aircraft} ${f.registration ? `(${f.registration})` : ''}</div>
                    <div style="font-size:11px; font-family:'JetBrains Mono', monospace; color:#059669;">${(f.altitude || 0).toLocaleString()} ft • ${f.speed || 0} kts • ETA ${f.arrivalTime || '—'} IST</div>
                  </div>
                  <div style="display:flex; flex-direction:column; gap:4px;">
                    <button type="button" class="sky-btn-primary" style="padding:5px 10px; font-size:11px;" onclick="window.aeroApp.trackOnRadar('${f.id}')">Track</button>
                    <a href="${f.verifyLinks?.flightradar24 || 'https://www.flightradar24.com'}" target="_blank" rel="noopener noreferrer" class="sky-btn-outline" style="padding:4px 8px; font-size:10px;">FR24 ↗</a>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        `;
      } else {
        adsbSection.innerHTML = '';
      }
    }

    if ((data.totalResults || 0) === 0) {
      this.showNotOperationalDialog({
        title: 'Flight Not Operational',
        message: `No scheduled flights are currently operational on ${data.origin.code} ➔ ${data.destination.code} for ${data.departDate}.`
      });
    }

    this.renderFlightCards();
  }

  getActiveFlightsPool() {
    const data = this.lastSearchData;
    if (!data) return [];
    const basePool = this.searchState.activeLeg === 'return' && data.tripType === 'round'
      ? [...(data.returnFlights || [])]
      : [...(data.flights || [])];

    let list = basePool.filter((f) => (f.convenienceScore || 0) >= this.searchState.minConvenience);

    if (this.searchState.stopsFilter === '0') {
      list = list.filter((f) => f.stops === 0);
    } else if (this.searchState.stopsFilter === '1') {
      list = list.filter((f) => f.stops <= 1);
    }

    if (this.searchState.timeFilter !== 'all') {
      list = list.filter((f) => {
        const m = f.departureMinutes || 0;
        if (this.searchState.timeFilter === 'morning') return m >= 300 && m < 720;
        if (this.searchState.timeFilter === 'afternoon') return m >= 720 && m < 1020;
        if (this.searchState.timeFilter === 'evening') return m >= 1020 && m < 1320;
        if (this.searchState.timeFilter === 'night') return m >= 1320 || m < 300;
        return true;
      });
    }

    if (this.searchState.digiYatraOnly) {
      list = list.filter((f) => f.digiYatra);
    }

    if (this.searchState.selectedAirlines) {
      list = list.filter((f) => this.searchState.selectedAirlines.includes(f.airline.split(' and ')[0].split(',')[0].trim()));
    }

    if (this.searchState.sortBy === 'cheapest') {
      list.sort((a, b) => (a.priceInr ?? 9999999) - (b.priceInr ?? 9999999));
    } else if (this.searchState.sortBy === 'fastest') {
      list.sort((a, b) => (a.durationMinutes || 9999) - (b.durationMinutes || 9999));
    } else {
      list.sort((a, b) => {
        const sA = (a.convenienceScore || 0) * 120 - (a.priceInr || 99999) * 0.01 - (a.durationMinutes || 0) * 2;
        const sB = (b.convenienceScore || 0) * 120 - (b.priceInr || 99999) * 0.01 - (b.durationMinutes || 0) * 2;
        return sB - sA;
      });
    }

    return list;
  }

  renderFlightCards() {
    const data = this.lastSearchData;
    const container = document.getElementById('roster-cards-container');
    if (!data || !container) return;

    const flights = this.getActiveFlightsPool();
    this.updateSummaryAndSortMetrics(data, flights);

    if (flights.length === 0) {
      const legPool = this.searchState.activeLeg === 'return' && data.tripType === 'round'
        ? (data.returnFlights || [])
        : (data.flights || []);
      const isNoNonstop = this.searchState.stopsFilter === '0' && legPool.filter((f) => f.stops === 0).length === 0;
      const reasonMsg = legPool.length === 0
        ? `No flights are operational on ${data.origin.code} ↔ ${data.destination.code} for the selected date.`
        : (isNoNonstop
          ? `No nonstop flights are operating on ${data.origin.code} ↔ ${data.destination.code} for the selected date.`
          : 'No live flights match your active filters.');

      if (legPool.length === 0 || isNoNonstop) {
        this.showNotOperationalDialog({
          title: 'Flight Not Operational',
          message: reasonMsg,
          showResetButton: legPool.length > 0
        });
      }

      container.innerHTML = `
        <div class="travel-card" style="padding:32px; text-align:center; color:#64748b;">
          <div style="font-weight:800; color:#dc2626; font-size:16px; margin-bottom:6px;">Flight Not Operational</div>
          <div style="font-size:13px; color:#475569; margin-bottom:14px;">${reasonMsg}</div>
          <button type="button" class="sky-btn-primary" onclick="window.aeroApp.resetSearchFilters()">Reset Filters</button>
        </div>
      `;
      return;
    }

    const fareBadgeText =
      this.searchState.fareType === 'student' ? 'Student Concession Eligible (-10% + 10kg on carrier)' :
      this.searchState.fareType === 'armed_forces' ? 'Armed Forces Fare Eligible on carrier' :
      this.searchState.fareType === 'senior' ? 'Senior Citizen 60+ Eligible on carrier' : '';

    container.innerHTML = flights
      .slice(0, 150)
      .map((f, idx) => {
        const bd = f.convenienceBreakdown || {};
        const priceDisplay = f.priceInr != null ? `₹${f.priceInr.toLocaleString('en-IN')}` : 'Check Airline';
        const paxSuffix = (data.adults || 1) > 1 ? ` (${data.adults} adults)` : '';
        const subPrice = f.priceInr == null
          ? 'Fare not on Google OTA — click Select'
          : (f.isRoundTripTotal ? `Round trip total${paxSuffix}` : (this.searchState.activeLeg === 'return' ? `One-way return leg${paxSuffix}` : `Lowest Google Flights OTA${paxSuffix}`));
        const subtitleParts = [fareBadgeText || f.origin?.name, f.aircraft, f.legroom].filter(Boolean);

        return `
          <article class="sky-flight-card">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
              <div style="display:flex; align-items:center; gap:10px;">
                ${f.airlineLogo
                  ? `<img src="${f.airlineLogo}" alt="${f.airline}" width="32" height="32" style="border-radius:6px; object-fit:contain; background:#f8fafc;" />`
                  : `<span class="sky-airline-chip">${f.airlineCode}</span>`}
                <div>
                  <div style="font-size:15px; font-weight:700; color:#0f172a;">${f.airline} <span style="font-family:'JetBrains Mono', monospace; font-size:12.5px; color:#0062e3; margin-left:6px;">${f.flightNumber}</span></div>
                  <div style="font-size:11.5px; color:#64748b;">${subtitleParts.join(' • ')}</div>
                </div>
              </div>
              <div style="text-align:right;">
                <div style="font-family:'JetBrains Mono', monospace; font-size:21px; font-weight:800; color:#0f172a;">${priceDisplay}</div>
                <div style="font-size:11px; color:#059669; font-weight:600;">${subPrice}</div>
              </div>
            </div>

            <div class="sky-flight-main">
              <div>
                <div style="font-size:20px; font-weight:800; color:#0f172a;">${f.departureTime}</div>
                <div style="font-size:12px; font-weight:600; color:#475569;">${f.origin?.code} • ${f.depDayLabel || ''}</div>
              </div>

              <div style="text-align:center;">
                <div style="font-size:12px; font-weight:700; color:#334155;">${f.duration}</div>
                <div class="sky-route-line"></div>
                <div style="font-size:11px; font-weight:600; color:${f.stops === 0 ? '#059669' : '#b45309'};">${f.stopDetails}</div>
              </div>

              <div style="text-align:right;">
                <div style="font-size:20px; font-weight:800; color:#0f172a;">${f.arrivalTime}${f.nextDayArrival ? '<sup style="color:#dc2626; font-size:11px;">+1</sup>' : ''}</div>
                <div style="font-size:12px; font-weight:600; color:#475569;">${f.destination?.code} • ${f.arrDayLabel || ''}</div>
              </div>
            </div>

            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:14px; padding-top:12px; border-top:1px solid #f1f5f9; flex-wrap:wrap; gap:10px;">
              <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                <span class="sky-tag blue">Convenience ${f.convenienceScore}/100</span>
                <span class="sky-tag">${f.baggage}</span>
                ${f.digiYatra ? `<span class="sky-tag blue">DigiYatra</span>` : ''}
                ${f.co2Kg ? `<span class="sky-tag green">${f.co2Kg} kg CO₂e</span>` : ''}
              </div>

              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="sky-btn-outline" onclick="window.aeroApp.toggleCarrierDetails(${idx})">Details ▾</button>
                <button type="button" class="sky-btn-outline" onclick="window.aeroApp.saveRealFlightToWatchlist(${idx})">+ Watchlist</button>
                <a href="${data.verifyLinks?.googleFlights || '#'}" target="_blank" rel="noopener noreferrer" class="sky-btn-primary">Select ➔</a>
              </div>
            </div>

            <div id="flight-details-${idx}" style="display:none; margin-top:12px; padding:12px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; font-size:12px; color:#334155;">
              <div style="font-weight:700; color:#0f172a; margin-bottom:6px;">Itinerary & Multi-Factor Convenience Breakdown</div>
              <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:8px; margin-bottom:8px;">
                <div>Directness: <strong>${bd.directness ?? 100}/100</strong></div>
                <div>Time Window: <strong>${bd.timingSlot ?? 85}/100</strong></div>
                <div>DigiYatra: <strong>${bd.digiYatra ?? 80}/100</strong></div>
                <div>Service: <strong>${bd.service ?? 82}/100</strong></div>
              </div>
              <div style="font-size:11.5px; color:#475569;">
                Departs ${f.origin?.name} → Arrives ${f.destination?.name}. DGCA cutoffs: Bag drop -60m • Boarding -45m • Gate close -20m.
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  trackOnRadar(flightId) {
    sessionStorage.setItem('aerotrack_selected_flight', flightId);
    const flight = this.flights.find((f) => f.id === flightId);
    if (flight?.routeVerified && flight.origin && flight.destination) {
      window.location.href = `index.html?flightId=${encodeURIComponent(flightId)}&origin=${encodeURIComponent(flight.origin.code)}&destination=${encodeURIComponent(flight.destination.code)}`;
    } else {
      window.location.href = `index.html?flightId=${encodeURIComponent(flightId)}`;
    }
  }

  /* ========================================================================
     Price Intelligence (prices.html)
     ======================================================================== */
  initPriceIntelPage() {
    this.priceTracker = new window.AeroPriceTracker();
    this.priceTracker.init('priceTrendCanvas');

    const origSel = document.getElementById('price-origin-select');
    const destSel = document.getElementById('price-dest-select');
    const cabinSel = document.getElementById('price-cabin-select');
    const tripSel = document.getElementById('price-trip-select');

    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('origin') && origSel) origSel.value = urlParams.get('origin').toUpperCase();
    if (urlParams.get('destination') && destSel) destSel.value = urlParams.get('destination').toUpperCase();

    const reload = () => this.loadPriceBenchmark(
      origSel?.value || 'DEL',
      destSel?.value || 'BOM',
      cabinSel?.value || 'economy',
      tripSel?.value || 'oneway'
    );
    [origSel, destSel, cabinSel, tripSel].forEach((el) => {
      if (el) el.addEventListener('change', reload);
    });
    reload();
  }

  swapPriceRoute() {
    const origSel = document.getElementById('price-origin-select');
    const destSel = document.getElementById('price-dest-select');
    if (!origSel || !destSel) return;
    const tmp = origSel.value;
    origSel.value = destSel.value;
    destSel.value = tmp;
    this.loadPriceBenchmark(
      origSel.value,
      destSel.value,
      document.getElementById('price-cabin-select')?.value || 'economy',
      document.getElementById('price-trip-select')?.value || 'oneway'
    );
  }

  async loadPriceBenchmark(origin, destination, cabin = 'economy', tripType = 'oneway') {
    try {
      const data = await this.apiGet('/api/prices/trends', { origin, destination, cabin, tripType });
      if (!data) return;
      this.lastPriceData = data;

      const titleEl = document.getElementById('price-chart-title');
      if (titleEl) titleEl.textContent = `Corridor Fare Curve (${origin} ➔ ${destination} • ${cabin === 'business' ? 'Business' : 'Economy'})`;

      const searchLink = document.getElementById('price-search-flights-link');
      if (searchLink) searchLink.href = `flights.html?origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}`;

      const linksEl = document.getElementById('price-verify-links');
      if (linksEl && data.verifyLinks) {
        linksEl.innerHTML = `
          <a href="${data.verifyLinks.googleFlights}" target="_blank" rel="noopener noreferrer" class="sky-btn-outline">Google Flights ↗</a>
          <a href="${data.verifyLinks.makemytrip}" target="_blank" rel="noopener noreferrer" class="sky-btn-outline">MakeMyTrip ↗</a>
          <a href="${data.verifyLinks.goibibo}" target="_blank" rel="noopener noreferrer" class="sky-btn-outline">Goibibo ↗</a>
        `;
      }

      if (this.priceTracker) this.priceTracker.setData(data);
      this.renderPriceTargetStatus(origin, destination, data.currentPrice);
    } catch (e) {}
  }

  savePriceTarget() {
    const orig = document.getElementById('price-origin-select')?.value || 'DEL';
    const dest = document.getElementById('price-dest-select')?.value || 'BOM';
    const val = Number(document.getElementById('price-target-input')?.value || 0);
    if (!val || val < 500) return;

    const alerts = JSON.parse(localStorage.getItem('aerotrack_price_targets') || '{}');
    alerts[`${orig}-${dest}`] = val;
    localStorage.setItem('aerotrack_price_targets', JSON.stringify(alerts));
    this.renderPriceTargetStatus(orig, dest, this.lastPriceData?.currentPrice || 0);
  }

  renderPriceTargetStatus(orig, dest, currentPrice) {
    const el = document.getElementById('price-target-status');
    const inp = document.getElementById('price-target-input');
    if (!el) return;

    const alerts = JSON.parse(localStorage.getItem('aerotrack_price_targets') || '{}');
    const target = alerts[`${orig}-${dest}`];
    if (!target) {
      el.textContent = 'No price target set for this route yet.';
      return;
    }
    if (inp && !inp.value) inp.value = target;
    if (currentPrice && currentPrice <= target) {
      el.innerHTML = `<span style="color:#059669; font-weight:700;">Target hit! Benchmark ₹${currentPrice.toLocaleString('en-IN')} ≤ your ₹${target.toLocaleString('en-IN')} target.</span>`;
    } else {
      el.innerHTML = `Watching <strong>${orig}➔${dest}</strong> below <strong>₹${target.toLocaleString('en-IN')}</strong> (currently ~₹${(currentPrice || 0).toLocaleString('en-IN')}).`;
    }
  }

  /* ========================================================================
     Special Fares & Live Highlights (deals.html)
     ======================================================================== */
  filterDealsCategory(cat) {
    this.dealsCategory = cat;
    document.querySelectorAll('[data-prog-cat]').forEach((b) => {
      b.classList.toggle('active', b.dataset.progCat === cat);
    });
    this.renderDealsPage();
  }

  renderDealsPage() {
    const recContainer = document.getElementById('recommendations-grid');
    if (recContainer) {
      if (this.recommendations && this.recommendations.mode === 'live_airspace') {
        const cards = [
          { key: 'fastestAirborne', tag: 'Fastest Ground Speed Live' },
          { key: 'highestCruise', tag: 'Highest Flight Level Live' },
          { key: 'nearestArrival', tag: 'Closest to Destination' }
        ];
        recContainer.innerHTML = cards
          .map((c) => {
            const f = this.recommendations[c.key];
            if (!f) return '';
            return `
              <div class="travel-card" style="padding:16px; cursor:pointer;" onclick="window.aeroApp.trackOnRadar('${f.id}')">
                <span class="sky-tag blue">${c.tag}</span>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px;">
                  <strong style="font-size:18px; color:#0f172a;">${f.flightNumber} • ${f.origin?.code} ➔ ${f.destination?.code}</strong>
                  <span style="font-family:'JetBrains Mono', monospace; font-size:12px; color:#059669; font-weight:700;">${(f.altitude || 0).toLocaleString()} ft</span>
                </div>
                <div style="font-size:12.5px; color:#475569; margin-top:6px;">${f.recommendationReason}</div>
              </div>
            `;
          })
          .join('');
      } else {
        recContainer.innerHTML = `<div class="travel-card" style="padding:16px; color:#64748b;">Syncing live ADS-B highlights...</div>`;
      }
    }

    const dealsContainer = document.getElementById('deals-coupons-grid');
    if (dealsContainer && Array.isArray(this.deals)) {
      const list = this.dealsCategory === 'all'
        ? this.deals
        : this.deals.filter((d) => d.category === this.dealsCategory);

      dealsContainer.innerHTML = list
        .map((d) => {
          const fareParam = d.id === 'prog-student-concession' ? 'student' : (d.id === 'prog-senior-armed' ? 'senior' : '');
          return `
            <div class="travel-card" style="padding:18px; display:flex; flex-direction:column; justify-content:space-between; gap:10px;">
              <div>
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <span style="font-family:'JetBrains Mono', monospace; font-size:13px; font-weight:700; color:#0062e3;">${d.code}</span>
                  <span class="sky-tag">${d.tag}</span>
                </div>
                <h3 style="font-size:15px; font-weight:700; color:#0f172a; margin:8px 0 4px;">${d.title}</h3>
                <p style="font-size:12.5px; color:#334155; margin:0;">${d.discountText}</p>
                <div style="font-size:11.5px; color:#64748b; margin-top:6px;">${d.expiry}</div>
              </div>
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                ${fareParam ? `<a href="flights.html?fareType=${fareParam}" class="sky-btn-primary" style="flex:1; font-size:12px;">Apply in Search ➔</a>` : ''}
                ${d.officialUrl ? `<a href="${d.officialUrl}" target="_blank" rel="noopener noreferrer" class="sky-btn-outline" style="flex:1;">Official Portal ↗</a>` : ''}
              </div>
            </div>
          `;
        })
        .join('');
    }
  }

  /* ========================================================================
     Fleet & Watchlist Manager (fleet.html)
     ======================================================================== */
  setupFleetPage() {
    this.renderFleetStats();
    this.renderWatchlistSection();
    this.renderFleetTable();

    const form = document.getElementById('form-register-flight');
    if (form) {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const editId = document.getElementById('reg-edit-id')?.value || '';
        const payload = {
          flightNumber: document.getElementById('reg-flight-num').value,
          airline: document.getElementById('reg-airline').value,
          origin: document.getElementById('reg-origin').value,
          destination: document.getElementById('reg-destination').value,
          departureTime: document.getElementById('reg-dep-time').value,
          arrivalTime: document.getElementById('reg-arr-time').value,
          terminal: document.getElementById('reg-terminal').value,
          gate: document.getElementById('reg-gate').value,
          status: document.getElementById('reg-status').value
        };

        try {
          if (editId) {
            await this.apiPut(`/api/flights/${encodeURIComponent(editId)}`, payload);
            this.showToast(`Updated watchlist flight ${payload.flightNumber}.`);
          } else {
            await this.apiPost('/api/flights', payload);
            this.showToast(`Added ${payload.flightNumber} to watchlist.`);
          }
          document.getElementById('dialog-register-watchlist')?.close();
          form.reset();
          await this.loadFlights();
        } catch (err) {
          alert(`Save failed: ${err.message}`);
        }
      };
    }
  }

  editWatchlistById(id) {
    const flight = this.flights.find((f) => f.id === id);
    if (flight) this.openWatchlistModal(flight);
  }

  openWatchlistModal(flightToEdit = null) {
    const dialog = document.getElementById('dialog-register-watchlist');
    const title = document.getElementById('watchlist-dialog-title');
    if (!dialog) return;

    document.getElementById('reg-edit-id').value = flightToEdit?.id || '';
    document.getElementById('reg-flight-num').value = flightToEdit?.flightNumber || '';
    document.getElementById('reg-airline').value = flightToEdit?.airline || '';
    document.getElementById('reg-origin').value = flightToEdit?.origin?.code || '';
    document.getElementById('reg-destination').value = flightToEdit?.destination?.code || '';
    document.getElementById('reg-dep-time').value = flightToEdit?.departureTime || '';
    document.getElementById('reg-arr-time').value = flightToEdit?.arrivalTime || '';
    document.getElementById('reg-terminal').value = flightToEdit?.terminal || '';
    document.getElementById('reg-gate').value = flightToEdit?.gate || '';
    document.getElementById('reg-status').value = flightToEdit?.status || 'Scheduled';

    if (title) title.textContent = flightToEdit ? `Edit ${flightToEdit.flightNumber}` : 'Add Watchlist Flight';
    dialog.showModal();
  }

  async deleteWatchlistFlight(id) {
    try {
      await this.apiDelete(`/api/flights/${encodeURIComponent(id)}`);
      this.showToast('Watchlist entry removed.');
      await this.loadFlights();
    } catch (err) {
      alert(`Delete failed: ${err.message}`);
    }
  }

  renderWatchlistSection() {
    const box = document.getElementById('watchlist-container');
    if (!box) return;
    const watchItems = this.flights.filter((f) => f.isWatchlist);
    if (watchItems.length === 0) {
      box.innerHTML = `<span style="color:#64748b;">No custom watchlist flights saved yet. Click "+ New Entry" to add or edit a schedule.</span>`;
      return;
    }

    box.innerHTML = `
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:10px;">
        ${watchItems.map((w) => `
          <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:12px; display:flex; justify-content:space-between; align-items:center; gap:10px;">
            <div>
              <div style="font-weight:700; color:#0f172a;">${w.flightNumber} • ${w.origin?.code} ➔ ${w.destination?.code}</div>
              <div style="font-size:12px; color:#475569;">${w.airline} • ${w.status} ${w.departureTime ? `• ${w.departureTime}` : ''} ${w.gate ? `• Gate ${w.gate}` : ''}</div>
            </div>
            <div style="display:flex; gap:6px;">
              <button type="button" class="sky-btn-outline" style="padding:4px 10px;" onclick="window.aeroApp.checkWatchlistLiveStatus('${w.flightNumber}')">Live Status</button>
              <button type="button" class="sky-btn-outline" style="padding:4px 10px;" onclick="window.aeroApp.editWatchlistById('${w.id}')">Edit</button>
              <button type="button" class="sky-btn-outline" style="padding:4px 10px; color:#dc2626;" onclick="window.aeroApp.deleteWatchlistFlight('${w.id}')">Delete</button>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  toggleFleetVerified(checked) {
    this.filters.verifiedOnly = checked;
    this.loadFlights();
  }

  renderFleetStats() {
    if (!this.stats) return;
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    set('stat-fleet-total', this.stats.totalTracked ?? '0');
    set('stat-fleet-inair', this.stats.inFlight ?? '0');
    set('stat-fleet-verified', this.stats.verifiedRoutes ?? '0');
    set('stat-fleet-mode', this.stats.telemetrySource || 'Offline');
    set('stat-fleet-db', this.stats.databaseMode || 'Memory Store');
  }

  renderFleetBreakdown() {
    if (!this.fleetSummary) return;
    const elAirlines = document.getElementById('fleet-top-airlines');
    const elAircraft = document.getElementById('fleet-top-aircraft');

    if (elAirlines) {
      elAirlines.innerHTML = (this.fleetSummary.topAirlines || [])
        .map((a) => `<div style="display:flex; justify-content:space-between; padding:3px 0; border-bottom:1px solid #f1f5f9;"><span>${a.name}</span><strong style="color:#0062e3; font-family:'JetBrains Mono', monospace;">${a.count}</strong></div>`)
        .join('') || 'Syncing...';
    }
    if (elAircraft) {
      elAircraft.innerHTML = (this.fleetSummary.topAircraft || [])
        .map((a) => `<div style="display:flex; justify-content:space-between; padding:3px 0; border-bottom:1px solid #f1f5f9;"><span>${a.model}</span><strong style="color:#059669; font-family:'JetBrains Mono', monospace;">${a.count}</strong></div>`)
        .join('') || 'Syncing...';
    }
  }

  renderFleetTable() {
    const tbody = document.getElementById('fleet-table-body');
    if (!tbody) return;

    tbody.innerHTML = this.flights
      .filter((f) => !f.isWatchlist)
      .slice(0, 120)
      .map((f) => {
        const routeStr = f.routeVerified && f.origin && f.destination
          ? `<strong style="color:#059669;">${f.origin.code} ➔ ${f.destination.code}</strong>`
          : `<span style="color:#94a3b8;">ADS-B Track</span>`;
        const istEst = f.routeVerified && f.arrivalTime
          ? `<span style="font-family:'JetBrains Mono', monospace; font-size:11.5px;">${f.departureTime || '—'} → ${f.arrivalTime}</span>`
          : '—';
        const regAc = `${f.registration ? `${f.registration} • ` : ''}${f.aircraft || '—'}`;
        return `
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 14px; font-family:'JetBrains Mono', monospace; font-weight:700; color:#0f172a;">${f.flightNumber}</td>
            <td style="padding: 10px 14px; color:#334155;">${f.airline}</td>
            <td style="padding: 10px 14px; color:#475569; font-size:12px;">${regAc}</td>
            <td style="padding: 10px 14px; font-family:'JetBrains Mono', monospace;">${routeStr}</td>
            <td style="padding: 10px 14px; color:#475569;">${istEst}</td>
            <td style="padding: 10px 14px; font-family:'JetBrains Mono', monospace; color:#0062e3;">${(f.altitude || 0).toLocaleString()} ft</td>
            <td style="padding: 10px 14px; font-family:'JetBrains Mono', monospace;">${f.speed || 0} kts</td>
            <td style="padding: 10px 14px; text-align: right; white-space: nowrap;">
              <button type="button" onclick="window.aeroApp.trackOnRadar('${f.id}')" class="sky-btn-outline" style="padding:4px 10px;">Track</button>
              ${f.verifyLinks?.flightradar24 ? `<a href="${f.verifyLinks.flightradar24}" target="_blank" rel="noopener noreferrer" class="sky-btn-outline" style="padding:4px 8px; margin-left:4px;">FR24 ↗</a>` : ''}
            </td>
          </tr>
        `;
      })
      .join('');
  }

  setupKeyboardShortcuts() {
    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
      if (e.key === '/') {
        e.preventDefault();
        document.getElementById('global-flight-search')?.focus();
      } else if (e.key === ' ' && this.radar) {
        e.preventDefault();
        this.toggleCameraLock();
      } else if (e.key === 'Escape') {
        this.closeAllDrawers();
        this.closeAircraftPanel();
      }
    });
  }

  checkWatchlistLiveStatus(flightNum) {
    const target = (flightNum || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    const match = this.flights.find((f) => {
      if (f.isWatchlist) return false;
      const fn = (f.flightNumber || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
      const cs = (f.callsign || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
      return fn === target || cs === target;
    });
    if (match) {
      this.trackOnRadar(match.id);
    } else {
      this.showNotOperationalDialog({
        title: 'Flight Not Operational',
        flightQuery: flightNum,
        message: `Flight "${flightNum}" is not currently airborne or running in live ADS-B coverage.`
      });
    }
  }

  showNotOperationalDialog({ title = 'Flight Not Operational', message = 'This flight is not running currently.', showResetButton = false } = {}) {
    let dialog = document.getElementById('dialog-not-operational');
    const isRadarDark = document.body.classList.contains('radar-page');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'dialog-not-operational';
      dialog.style.cssText = isRadarDark
        ? 'border:1px solid #334155; border-radius:14px; padding:24px; max-width:420px; width:90%; background:#111827; color:#f8fafc; box-shadow:0 24px 50px rgba(0,0,0,0.65); margin:auto;'
        : 'border:1px solid #cbd5e1; border-radius:14px; padding:24px; max-width:420px; width:90%; background:#ffffff; color:#0f172a; box-shadow:0 24px 50px rgba(15,23,42,0.22); margin:auto;';
      document.body.appendChild(dialog);
    }

    const subColor = isRadarDark ? '#cbd5e1' : '#475569';
    const closeBtnStyle = isRadarDark
      ? 'padding:8px 16px; border-radius:8px; border:none; background:#f5c518; color:#0f172a; font-weight:700; cursor:pointer;'
      : 'padding:8px 16px; border-radius:8px; border:none; background:#0062e3; color:#ffffff; font-weight:700; cursor:pointer;';
    const secBtnStyle = isRadarDark
      ? 'padding:8px 14px; border-radius:8px; border:1px solid #475569; background:transparent; color:#e2e8f0; font-weight:600; cursor:pointer;'
      : 'padding:8px 14px; border-radius:8px; border:1px solid #cbd5e1; background:#f8fafc; color:#0f172a; font-weight:600; cursor:pointer;';

    dialog.innerHTML = `
      <div style="display:flex; align-items:center; gap:10px; margin-bottom:10px;">
        <span style="display:inline-flex; align-items:center; justify-content:center; width:34px; height:34px; border-radius:999px; background:rgba(220,38,38,0.14); color:#dc2626; font-size:17px; font-weight:800;">!</span>
        <h3 style="margin:0; font-size:17px; font-weight:800;">${title}</h3>
      </div>
      <p id="not-op-dialog-msg" style="margin:0 0 18px 0; font-size:13.5px; line-height:1.55; color:${subColor};">${message}</p>
      <div style="display:flex; justify-content:flex-end; gap:8px;">
        ${showResetButton ? `<button type="button" id="not-op-reset-btn" style="${secBtnStyle}">Reset Filters</button>` : ''}
        <button type="button" id="not-op-close-btn" style="${closeBtnStyle}">OK, Got It</button>
      </div>
    `;

    dialog.querySelector('#not-op-close-btn').onclick = () => dialog.close();
    const resetBtn = dialog.querySelector('#not-op-reset-btn');
    if (resetBtn) {
      resetBtn.onclick = () => {
        dialog.close();
        this.resetSearchFilters();
      };
    }

    if (dialog.open) dialog.close();
    dialog.showModal();
  }

  showToast(msg) {
    let container = document.getElementById('hud-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'hud-toast-container';
      container.className = 'hud-toast-container';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = 'hud-toast';
    toast.textContent = msg;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 350);
    }, 3200);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.aeroApp = new AeroApp();
  window.aeroApp.init();
});
