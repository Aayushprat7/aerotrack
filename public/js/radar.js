// AeroTrack Radar & Geospatial Engine
// Clean Flightradar24-style rendering: yellow aircraft markers, altitude-colored breadcrumb trails, geodesic route arcs

class AeroRadarEngine {
  constructor() {
    this.map = null;
    this.markers = {};
    this.routePolylines = {};
    this.trailPolylines = [];
    this.airportMarkers = [];
    this.selectedFlightId = null;
    this.selectedFlight = null;

    this.cameraLock = false;
    this.onCameraLockChange = null;
    this.onFlightSelect = null;

    this.tileLayers = {};
    this.activeLayerName = 'topo';

    this.filterMode = 'all';
    this.verifiedOnly = false;
    this.activeCorridor = null;
    this.onFocusChange = null;
  }

  init(mapContainerId) {
    this.map = L.map(mapContainerId, {
      center: [21.5, 78.5],
      zoom: 5,
      minZoom: 3,
      maxZoom: 16,
      zoomControl: true,
      attributionControl: false
    });

    this.tileLayers.topo = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      subdomains: ['server', 'services']
    });

    this.tileLayers.satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19
    });

    this.tileLayers.dark = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16
    });

    this.tileLayers[this.activeLayerName].addTo(this.map);

    this.map.on('dragstart', () => {
      if (this.cameraLock) {
        this.cameraLock = false;
        if (this.onCameraLockChange) this.onCameraLockChange(false);
      }
    });

    this.renderAirportBeacons();
  }

  setMapLayer(layerName) {
    if (!this.tileLayers[layerName] || layerName === this.activeLayerName) return;
    this.map.removeLayer(this.tileLayers[this.activeLayerName]);
    this.activeLayerName = layerName;
    this.tileLayers[this.activeLayerName].addTo(this.map);
  }

  setCameraLock(enabled) {
    this.cameraLock = enabled;
    if (this.onCameraLockChange) this.onCameraLockChange(this.cameraLock);

    if (this.cameraLock && this.selectedFlight && this.selectedFlight.currentLat != null) {
      this.map.panTo([this.selectedFlight.currentLat, this.selectedFlight.currentLon], {
        animate: true,
        duration: 0.7
      });
    }
  }

  renderAirportBeacons() {
    const airports = [
      { code: 'DEL', name: 'Indira Gandhi Intl', lat: 28.5562, lon: 77.1000 },
      { code: 'BOM', name: 'Chhatrapati Shivaji Maharaj Intl', lat: 19.0896, lon: 72.8656 },
      { code: 'BLR', name: 'Kempegowda Intl', lat: 13.1986, lon: 77.7066 },
      { code: 'HYD', name: 'Rajiv Gandhi Intl', lat: 17.2403, lon: 78.4294 },
      { code: 'CCU', name: 'Netaji Subhash Chandra Bose Intl', lat: 22.6547, lon: 88.4467 },
      { code: 'MAA', name: 'Chennai Intl', lat: 12.9941, lon: 80.1709 },
      { code: 'AMD', name: 'Ahmedabad Intl', lat: 23.0772, lon: 72.6347 },
      { code: 'COK', name: 'Cochin Intl', lat: 10.1518, lon: 76.3930 },
      { code: 'GOX', name: 'Goa Mopa Intl', lat: 15.7364, lon: 73.8683 },
      { code: 'GAU', name: 'Guwahati Intl', lat: 26.1061, lon: 91.5859 },
      { code: 'DXB', name: 'Dubai Intl', lat: 25.2532, lon: 55.3657 },
      { code: 'SIN', name: 'Singapore Changi', lat: 1.3644, lon: 103.9915 },
      { code: 'LHR', name: 'London Heathrow', lat: 51.4700, lon: -0.4543 }
    ];

    airports.forEach((ap) => {
      const html = `
        <div class="fr24-airport-beacon" title="${ap.name} (${ap.code})">
          <div class="beacon-core"></div>
          <span class="beacon-code">${ap.code}</span>
        </div>
      `;
      const icon = L.divIcon({
        className: 'fr24-airport-marker',
        html,
        iconSize: [38, 22],
        iconAnchor: [19, 11]
      });
      const marker = L.marker([ap.lat, ap.lon], { icon }).addTo(this.map);
      this.airportMarkers.push(marker);
    });
  }

  getAltitudeColor(altitude = 30000) {
    if (altitude < 8000) return '#22c55e';
    if (altitude < 20000) return '#eab308';
    if (altitude < 32000) return '#0ea5e9';
    return '#6366f1';
  }

  createFlightradarIcon(heading = 0, isSelected = false, flight = {}) {
    const planeColor = isSelected ? '#dc2626' : '#f5c518';
    const strokeColor = isSelected ? '#ffffff' : '#78350f';
    const size = isSelected ? 30 : 22;

    const showLabel = isSelected;
    const html = `
      <div class="fr24-plane-marker ${isSelected ? 'selected' : ''}" style="width: ${size}px; height: ${size}px;">
        <div style="transform: rotate(${heading}deg); transition: transform 0.6s ease; display: flex; align-items: center; justify-content: center; width: 100%; height: 100%;">
          <svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${planeColor}" stroke="${strokeColor}" stroke-width="0.9" style="filter: drop-shadow(0 1px 3px rgba(0,0,0,0.65));">
            <path d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/>
          </svg>
        </div>
        ${showLabel ? `
          <div class="fr24-plane-callsign" style="background: rgba(255,255,255,0.95); color: #0f172a; border: 1px solid #cbd5e1; border-left: 3px solid #f5c518;">
            <span class="callsign-text" style="color: #0f172a;">${flight.flightNumber}</span>
          </div>
        ` : ''}
      </div>
    `;

    return L.divIcon({
      className: 'custom-fr24-marker',
      html,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2]
    });
  }

  calculateArcCoordinates(lat1, lon1, lat2, lon2, numPoints = 60) {
    const points = [];
    const rLat1 = (lat1 * Math.PI) / 180;
    const rLon1 = (lon1 * Math.PI) / 180;
    const rLat2 = (lat2 * Math.PI) / 180;
    const rLon2 = (lon2 * Math.PI) / 180;

    const d = 2 * Math.asin(Math.sqrt(
      Math.pow(Math.sin((rLat1 - rLat2) / 2), 2) +
      Math.cos(rLat1) * Math.cos(rLat2) * Math.pow(Math.sin((rLon1 - rLon2) / 2), 2)
    ));
    if (!d) return [[lat1, lon1], [lat2, lon2]];

    for (let i = 0; i <= numPoints; i++) {
      const f = i / numPoints;
      const A = Math.sin((1 - f) * d) / Math.sin(d);
      const B = Math.sin(f * d) / Math.sin(d);
      const x = A * Math.cos(rLat1) * Math.cos(rLon1) + B * Math.cos(rLat2) * Math.cos(rLon2);
      const y = A * Math.cos(rLat1) * Math.sin(rLon1) + B * Math.cos(rLat2) * Math.sin(rLon2);
      const z = A * Math.sin(rLat1) + B * Math.sin(rLat2);
      const lat = Math.atan2(z, Math.sqrt(x * x + y * y));
      const lon = Math.atan2(y, x);
      points.push([(lat * 180) / Math.PI, (lon * 180) / Math.PI]);
    }
    return points;
  }

  clearTrails() {
    this.trailPolylines.forEach((line) => this.map.removeLayer(line));
    this.trailPolylines = [];
  }

  renderSelectedTrail(flight) {
    this.clearTrails();
    if (!flight || !Array.isArray(flight.trail) || flight.trail.length < 2) return;

    for (let i = 1; i < flight.trail.length; i++) {
      const p1 = flight.trail[i - 1];
      const p2 = flight.trail[i];
      const color = this.getAltitudeColor(p2.alt);
      const seg = L.polyline([[p1.lat, p1.lon], [p2.lat, p2.lon]], {
        color,
        weight: 3.5,
        opacity: 0.9
      }).addTo(this.map);
      this.trailPolylines.push(seg);
    }
  }

  renderFlights(flights, onSelectCallback) {
    if (!this.map) return;
    this.onFlightSelect = onSelectCallback;

    let suitableFlights = flights.filter((f) => !f.isWatchlist && f.currentLat != null && f.currentLon != null);

    if (this.verifiedOnly) {
      suitableFlights = suitableFlights.filter((f) => f.routeVerified || f.id === this.selectedFlightId);
    }

    if (this.filterMode === 'corridor' && this.activeCorridor) {
      const orig = this.activeCorridor.origin?.toUpperCase();
      const dest = this.activeCorridor.destination?.toUpperCase();
      suitableFlights = suitableFlights.filter((f) => {
        if (f.id === this.selectedFlightId) return true;
        if (!f.routeVerified) return false;
        const fOrig = f.origin?.code?.toUpperCase();
        const fDest = f.destination?.code?.toUpperCase();
        return (fOrig === orig && fDest === dest) || (fOrig === dest && fDest === orig);
      });
    } else if (suitableFlights.length > 220) {
      const prioritized = suitableFlights.slice(0, 220);
      if (this.selectedFlightId && !prioritized.some((f) => f.id === this.selectedFlightId)) {
        const sel = suitableFlights.find((f) => f.id === this.selectedFlightId);
        if (sel) prioritized.unshift(sel);
      }
      suitableFlights = prioritized;
    }

    suitableFlights.forEach((flight) => {
      const isSelected = flight.id === this.selectedFlightId;

      if (isSelected) {
        this.renderSelectedTrail(flight);
      }

      if (isSelected && flight.routeVerified && flight.origin && flight.destination) {
        const flownArc = this.calculateArcCoordinates(
          flight.origin.lat,
          flight.origin.lon,
          flight.currentLat,
          flight.currentLon,
          24
        );
        const remArc = this.calculateArcCoordinates(
          flight.currentLat,
          flight.currentLon,
          flight.destination.lat,
          flight.destination.lon,
          36
        );
        if (!this.routePolylines[flight.id]) {
          this.routePolylines[flight.id] = {
            done: L.polyline(flownArc, { color: '#eab308', opacity: 0.85, weight: 2.5 }).addTo(this.map),
            rem: L.polyline(remArc, { color: '#1e293b', opacity: 0.75, weight: 2, dashArray: '5, 6' }).addTo(this.map)
          };
        } else {
          this.routePolylines[flight.id].done.setLatLngs(flownArc);
          this.routePolylines[flight.id].rem.setLatLngs(remArc);
        }
      } else if (this.routePolylines[flight.id]) {
        this.map.removeLayer(this.routePolylines[flight.id].done);
        this.map.removeLayer(this.routePolylines[flight.id].rem);
        delete this.routePolylines[flight.id];
      }

      const latLng = [flight.currentLat, flight.currentLon];
      const icon = this.createFlightradarIcon(flight.heading || 0, isSelected, flight);

      const routeText = flight.routeVerified && flight.origin && flight.destination
        ? `<strong>${flight.origin.code} ➔ ${flight.destination.code}</strong>`
        : `<span>ADS-B Track Only</span>`;

      const tooltipHtml = `
        <div style="font-family: 'Inter', sans-serif; font-size: 11px; padding: 2px 4px; line-height: 1.4;">
          <strong>${flight.flightNumber}</strong> • ${flight.airline}<br/>
          Alt: ${(flight.altitude || 0).toLocaleString()} ft • ${flight.speed || 0} kts<br/>
          ${routeText}
        </div>
      `;

      if (this.markers[flight.id]) {
        this.markers[flight.id].setLatLng(latLng);
        this.markers[flight.id].setIcon(icon);
        this.markers[flight.id].setTooltipContent(tooltipHtml);
      } else {
        const marker = L.marker(latLng, { icon }).addTo(this.map);
        marker.bindTooltip(tooltipHtml, { direction: 'top', offset: [0, -10], opacity: 0.95 });
        marker.on('click', () => {
          if (this.onFlightSelect) this.onFlightSelect(flight);
        });
        this.markers[flight.id] = marker;
      }
    });

    const suitableFlightIds = new Set(suitableFlights.map((f) => f.id));
    Object.keys(this.markers).forEach((id) => {
      if (!suitableFlightIds.has(id)) {
        this.map.removeLayer(this.markers[id]);
        delete this.markers[id];
        if (this.routePolylines[id]) {
          this.map.removeLayer(this.routePolylines[id].done);
          this.map.removeLayer(this.routePolylines[id].rem);
          delete this.routePolylines[id];
        }
      }
    });

    if (this.cameraLock && this.selectedFlight && this.selectedFlight.currentLat != null) {
      this.map.panTo([this.selectedFlight.currentLat, this.selectedFlight.currentLon], {
        animate: true,
        duration: 0.7
      });
    }

    if (this.onFocusChange) {
      const livePool = flights.filter((f) => !f.isWatchlist);
      const active = livePool.find((f) => f.id === this.selectedFlightId) || this.selectedFlight;
      this.onFocusChange({
        mode: this.filterMode,
        verifiedOnly: this.verifiedOnly,
        corridor: this.activeCorridor,
        selectedFlight: active,
        suitableCount: suitableFlights.length,
        verifiedCount: livePool.filter((f) => f.routeVerified).length,
        totalAirspaceCount: livePool.length
      });
    }
  }

  focusFlight(flight) {
    if (!this.map || !flight || flight.currentLat == null) return;
    this.selectedFlightId = flight.id;
    this.selectedFlight = flight;

    if (flight.routeVerified && flight.origin?.lat != null && flight.destination?.lat != null) {
      const bounds = L.latLngBounds([
        [flight.origin.lat, flight.origin.lon],
        [flight.destination.lat, flight.destination.lon],
        [flight.currentLat, flight.currentLon]
      ]);
      this.map.fitBounds(bounds, { padding: [80, 80], maxZoom: 8, animate: true });
    } else {
      this.map.flyTo([flight.currentLat, flight.currentLon], 7, { duration: 0.9 });
    }
  }

  setCorridorFilter(originCode, destinationCode) {
    if (!originCode && !destinationCode) {
      this.activeCorridor = null;
      this.filterMode = 'all';
    } else {
      this.activeCorridor = { origin: originCode, destination: destinationCode };
      this.filterMode = 'corridor';
    }
  }

  showAllAirspace() {
    this.filterMode = 'all';
    this.activeCorridor = null;
    this.verifiedOnly = false;
    this.map.flyTo([21.5, 78.5], 5, { duration: 0.9 });
  }
}

window.AeroRadarEngine = AeroRadarEngine;
