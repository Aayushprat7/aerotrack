const fs = require('fs');
const path = require('path');

const CACHE_DIR = path.join(__dirname, '..', 'data', 'cache');
const PHOTO_CACHE_FILE = path.join(CACHE_DIR, 'photo-cache.json');
const PHOTO_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const METAR_TTL_MS = 15 * 60 * 1000; // 15 minutes

const HUB_ICAO_LIST = [
  'VIDP', 'VABB', 'VOBL', 'VOHS', 'VOMM', 'VECC',
  'VOGO', 'VOGA', 'VOCI', 'VAAH', 'VAPO', 'VIJP', 'VISR', 'VEGT'
];

class EnrichmentService {
  constructor() {
    this.photoCache = new Map();
    this.inFlightPhotos = new Set();
    this.metarCache = new Map(); // icao -> { fetchedAt, data }
    this.lastMetarFetch = 0;

    this.loadPhotoCache();
  }

  loadPhotoCache() {
    try {
      if (fs.existsSync(PHOTO_CACHE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(PHOTO_CACHE_FILE, 'utf8'));
        const now = Date.now();
        Object.entries(parsed).forEach(([k, v]) => {
          if (now - (v.cachedAt || 0) < PHOTO_TTL_MS) {
            this.photoCache.set(k, v);
          }
        });
      }
    } catch (e) {}
  }

  savePhotoCache() {
    try {
      if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
      const obj = {};
      this.photoCache.forEach((v, k) => { obj[k] = v; });
      fs.writeFileSync(PHOTO_CACHE_FILE, JSON.stringify(obj));
    } catch (e) {}
  }

  // 100% Free Unlimited Public API: Planespotters.net Aircraft Photo
  async getAircraftPhoto(registration, icao24) {
    const key = (registration || icao24 || '').toUpperCase().trim();
    if (!key) return null;

    const cached = this.photoCache.get(key);
    if (cached && Date.now() - cached.cachedAt < PHOTO_TTL_MS) {
      return cached.photo;
    }

    if (this.inFlightPhotos.has(key)) return null;
    this.inFlightPhotos.add(key);

    try {
      const endpoint = registration
        ? `https://api.planespotters.net/pub/photos/reg/${encodeURIComponent(registration.trim())}`
        : `https://api.planespotters.net/pub/photos/hex/${encodeURIComponent(icao24.trim().toLowerCase())}`;

      const res = await fetch(endpoint, {
        headers: { 'User-Agent': 'AeroTrack/2.0 (+https://github.com/aerotrack)' },
        signal: AbortSignal.timeout(5000)
      });

      if (!res.ok) {
        this.photoCache.set(key, { cachedAt: Date.now(), photo: null });
        return null;
      }

      const data = await res.json();
      const first = Array.isArray(data?.photos) && data.photos[0] ? data.photos[0] : null;
      const photo = first
        ? {
            src: first.thumbnail_large?.src || first.thumbnail?.src || null,
            photographer: first.photographer || 'Planespotters.net',
            link: first.link || 'https://www.planespotters.net'
          }
        : null;

      this.photoCache.set(key, { cachedAt: Date.now(), photo });
      this.savePhotoCache();
      return photo;
    } catch (e) {
      return null;
    } finally {
      this.inFlightPhotos.delete(key);
    }
  }

  // 100% Free Unlimited Public API: AviationWeather.gov Live METAR
  async refreshIndianHubWeather() {
    if (Date.now() - this.lastMetarFetch < METAR_TTL_MS && this.metarCache.size > 0) {
      return;
    }
    this.lastMetarFetch = Date.now();
    try {
      const url = `https://aviationweather.gov/api/data/metar?ids=${HUB_ICAO_LIST.join(',')}&format=json`;
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) return;
      const rows = await res.json();
      if (!Array.isArray(rows)) return;

      rows.forEach((m) => {
        if (!m.icaoId) return;
        this.metarCache.set(m.icaoId.toUpperCase(), {
          icao: m.icaoId.toUpperCase(),
          tempC: m.temp != null ? Math.round(m.temp) : null,
          windDir: m.wdir != null ? m.wdir : null,
          windKts: m.wspd != null ? Math.round(m.wspd) : null,
          visibilitySm: m.visib != null ? m.visib : null,
          qnh: m.altim != null ? Math.round(m.altim) : null,
          flightCategory: m.fltCat || null,
          wxString: m.wxString || null,
          rawOb: m.rawOb || null,
          obsTime: m.reportTime || null
        });
      });
    } catch (e) {
      // Non-fatal
    }
  }

  async getWeatherForIcao(icaoCode) {
    if (!icaoCode) return null;
    await this.refreshIndianHubWeather();
    const cached = this.metarCache.get(icaoCode.toUpperCase());
    if (cached) return cached;

    try {
      const res = await fetch(
        `https://aviationweather.gov/api/data/metar?ids=${encodeURIComponent(icaoCode.toUpperCase())}&format=json`,
        { signal: AbortSignal.timeout(4000) }
      );
      if (!res.ok) return null;
      const rows = await res.json();
      if (!Array.isArray(rows) || !rows[0]) return null;
      const m = rows[0];
      const formatted = {
        icao: m.icaoId.toUpperCase(),
        tempC: m.temp != null ? Math.round(m.temp) : null,
        windDir: m.wdir != null ? m.wdir : null,
        windKts: m.wspd != null ? Math.round(m.wspd) : null,
        visibilitySm: m.visib != null ? m.visib : null,
        qnh: m.altim != null ? Math.round(m.altim) : null,
        flightCategory: m.fltCat || null,
        wxString: m.wxString || null,
        rawOb: m.rawOb || null,
        obsTime: m.reportTime || null
      };
      this.metarCache.set(icaoCode.toUpperCase(), formatted);
      return formatted;
    } catch (e) {
      return null;
    }
  }
}

module.exports = new EnrichmentService();
