// Verified Reference Directory for Airports, Airlines, and ICAO Aircraft Types
// Used by AeroTrack live ADS-B enrichment and corridor intelligence

const AIRPORTS = {
  // Major Indian Domestic & International Hubs
  DEL: { code: 'DEL', icao: 'VIDP', name: 'Indira Gandhi International Airport', city: 'New Delhi', country: 'India', lat: 28.5562, lon: 77.1000, state: 'Delhi' },
  BOM: { code: 'BOM', icao: 'VABB', name: 'Chhatrapati Shivaji Maharaj Intl Airport', city: 'Mumbai', country: 'India', lat: 19.0896, lon: 72.8656, state: 'Maharashtra' },
  BLR: { code: 'BLR', icao: 'VOBL', name: 'Kempegowda International Airport', city: 'Bengaluru', country: 'India', lat: 13.1986, lon: 77.7066, state: 'Karnataka' },
  HYD: { code: 'HYD', icao: 'VOHS', name: 'Rajiv Gandhi International Airport', city: 'Hyderabad', country: 'India', lat: 17.2403, lon: 78.4294, state: 'Telangana' },
  MAA: { code: 'MAA', icao: 'VOMM', name: 'Chennai International Airport', city: 'Chennai', country: 'India', lat: 12.9941, lon: 80.1709, state: 'Tamil Nadu' },
  CCU: { code: 'CCU', icao: 'VECC', name: 'Netaji Subhas Chandra Bose Intl Airport', city: 'Kolkata', country: 'India', lat: 22.6547, lon: 88.4467, state: 'West Bengal' },
  GOI: { code: 'GOI', icao: 'VOGO', name: 'Goa Dabolim International Airport', city: 'Goa (Dabolim)', country: 'India', lat: 15.3808, lon: 73.8314, state: 'Goa' },
  GOX: { code: 'GOX', icao: 'VOGA', name: 'Manohar International Airport (Mopa)', city: 'Goa (Mopa)', country: 'India', lat: 15.7364, lon: 73.8683, state: 'Goa' },
  COK: { code: 'COK', icao: 'VOCI', name: 'Cochin International Airport', city: 'Kochi', country: 'India', lat: 10.1518, lon: 76.3930, state: 'Kerala' },
  AMD: { code: 'AMD', icao: 'VAAH', name: 'Sardar Vallabhbhai Patel Intl Airport', city: 'Ahmedabad', country: 'India', lat: 23.0772, lon: 72.6347, state: 'Gujarat' },
  PNQ: { code: 'PNQ', icao: 'VAPO', name: 'Pune International Airport', city: 'Pune', country: 'India', lat: 18.5822, lon: 73.9197, state: 'Maharashtra' },
  JAI: { code: 'JAI', icao: 'VIJP', name: 'Jaipur International Airport', city: 'Jaipur', country: 'India', lat: 26.8242, lon: 75.8122, state: 'Rajasthan' },
  SXR: { code: 'SXR', icao: 'VISR', name: 'Sheikh ul-Alam International Airport', city: 'Srinagar', country: 'India', lat: 33.9871, lon: 74.7742, state: 'Jammu & Kashmir' },
  GAU: { code: 'GAU', icao: 'VEGT', name: 'Lokpriya Gopinath Bordoloi Intl Airport', city: 'Guwahati', country: 'India', lat: 26.1061, lon: 91.5859, state: 'Assam' },
  LKO: { code: 'LKO', icao: 'VILK', name: 'Chaudhary Charan Singh Intl Airport', city: 'Lucknow', country: 'India', lat: 26.7606, lon: 80.8893, state: 'Uttar Pradesh' },
  IXC: { code: 'IXC', icao: 'VICG', name: 'Shaheed Bhagat Singh Intl Airport', city: 'Chandigarh', country: 'India', lat: 30.6735, lon: 76.7885, state: 'Chandigarh' },
  ATQ: { code: 'ATQ', icao: 'VIAR', name: 'Sri Guru Ram Dass Jee Intl Airport', city: 'Amritsar', country: 'India', lat: 31.7096, lon: 74.7973, state: 'Punjab' },
  TRV: { code: 'TRV', icao: 'VOTV', name: 'Thiruvananthapuram International Airport', city: 'Thiruvananthapuram', country: 'India', lat: 8.4821, lon: 76.9201, state: 'Kerala' },
  VNS: { code: 'VNS', icao: 'VIBN', name: 'Lal Bahadur Shastri Intl Airport', city: 'Varanasi', country: 'India', lat: 25.4524, lon: 82.8593, state: 'Uttar Pradesh' },
  PAT: { code: 'PAT', icao: 'VEPT', name: 'Jay Prakash Narayan Airport', city: 'Patna', country: 'India', lat: 25.5913, lon: 85.0880, state: 'Bihar' },
  BBI: { code: 'BBI', icao: 'VEBS', name: 'Biju Patnaik International Airport', city: 'Bhubaneswar', country: 'India', lat: 20.2444, lon: 85.8178, state: 'Odisha' },
  IDR: { code: 'IDR', icao: 'VAID', name: 'Devi Ahilya Bai Holkar Airport', city: 'Indore', country: 'India', lat: 22.7218, lon: 75.8011, state: 'Madhya Pradesh' },

  // Key International Gateways
  DXB: { code: 'DXB', icao: 'OMDB', name: 'Dubai International Airport', city: 'Dubai', country: 'UAE', lat: 25.2532, lon: 55.3657 },
  AUH: { code: 'AUH', icao: 'OMAA', name: 'Zayed International Airport', city: 'Abu Dhabi', country: 'UAE', lat: 24.4330, lon: 54.6511 },
  DOH: { code: 'DOH', icao: 'OTHH', name: 'Hamad International Airport', city: 'Doha', country: 'Qatar', lat: 25.2731, lon: 51.6081 },
  SIN: { code: 'SIN', icao: 'WSSS', name: 'Singapore Changi Airport', city: 'Singapore', country: 'Singapore', lat: 1.3644, lon: 103.9915 },
  BKK: { code: 'BKK', icao: 'VTBS', name: 'Suvarnabhumi Airport', city: 'Bangkok', country: 'Thailand', lat: 13.6900, lon: 100.7501 },
  KUL: { code: 'KUL', icao: 'WMKK', name: 'Kuala Lumpur International Airport', city: 'Kuala Lumpur', country: 'Malaysia', lat: 2.7456, lon: 101.7099 },
  LHR: { code: 'LHR', icao: 'EGLL', name: 'London Heathrow Airport', city: 'London', country: 'UK', lat: 51.4700, lon: -0.4543 },
  FRA: { code: 'FRA', icao: 'EDDF', name: 'Frankfurt Airport', city: 'Frankfurt', country: 'Germany', lat: 50.0379, lon: 8.5622 },
  CDG: { code: 'CDG', icao: 'LFPG', name: 'Paris Charles de Gaulle Airport', city: 'Paris', country: 'France', lat: 49.0097, lon: 2.5479 },
  JFK: { code: 'JFK', icao: 'KJFK', name: 'John F. Kennedy International Airport', city: 'New York', country: 'USA', lat: 40.6413, lon: -73.7781 },
  SFO: { code: 'SFO', icao: 'KSFO', name: 'San Francisco International Airport', city: 'San Francisco', country: 'USA', lat: 37.6213, lon: -122.3790 }
};

// Active ICAO airline prefixes (post-Nov 2024 Air India / Vistara consolidation)
const AIRLINE_ICAO_MAP = {
  IGO: { name: 'IndiGo', code: '6E', country: 'India', website: 'https://www.goindigo.in' },
  AIC: { name: 'Air India', code: 'AI', country: 'India', website: 'https://www.airindia.com' },
  AXB: { name: 'Air India Express', code: 'IX', country: 'India', website: 'https://www.airindiaexpress.com' },
  AKJ: { name: 'Akasa Air', code: 'QP', country: 'India', website: 'https://www.akasaair.com' },
  SEJ: { name: 'SpiceJet', code: 'SG', country: 'India', website: 'https://www.spicejet.com' },
  LLR: { name: 'Alliance Air', code: '9I', country: 'India', website: 'https://www.allianceair.in' },
  VTI: { name: 'Air India (ex-Vistara)', code: 'AI', country: 'India', website: 'https://www.airindia.com' },
  UAE: { name: 'Emirates', code: 'EK', country: 'UAE', website: 'https://www.emirates.com' },
  ETD: { name: 'Etihad Airways', code: 'EY', country: 'UAE', website: 'https://www.etihad.com' },
  QTR: { name: 'Qatar Airways', code: 'QR', country: 'Qatar', website: 'https://www.qatarairways.com' },
  SIA: { name: 'Singapore Airlines', code: 'SQ', country: 'Singapore', website: 'https://www.singaporeair.com' },
  THA: { name: 'Thai Airways', code: 'TG', country: 'Thailand', website: 'https://www.thaiairways.com' },
  MAS: { name: 'Malaysia Airlines', code: 'MH', country: 'Malaysia', website: 'https://www.malaysiaairlines.com' },
  FDB: { name: 'flydubai', code: 'FZ', country: 'UAE', website: 'https://www.flydubai.com' },
  ABY: { name: 'Air Arabia', code: 'G9', country: 'UAE', website: 'https://www.airarabia.com' },
  OMA: { name: 'Oman Air', code: 'WY', country: 'Oman', website: 'https://www.omanair.com' },
  GFA: { name: 'Gulf Air', code: 'GF', country: 'Bahrain', website: 'https://www.gulfair.com' },
  SVA: { name: 'Saudia', code: 'SV', country: 'Saudi Arabia', website: 'https://www.saudia.com' },
  KAC: { name: 'Kuwait Airways', code: 'KU', country: 'Kuwait', website: 'https://www.kuwaitairways.com' },
  JZR: { name: 'Jazeera Airways', code: 'J9', country: 'Kuwait', website: 'https://www.jazeeraairways.com' },
  BAW: { name: 'British Airways', code: 'BA', country: 'UK', website: 'https://www.britishairways.com' },
  VIR: { name: 'Virgin Atlantic', code: 'VS', country: 'UK', website: 'https://www.virginatlantic.com' },
  DLH: { name: 'Lufthansa', code: 'LH', country: 'Germany', website: 'https://www.lufthansa.com' },
  GEC: { name: 'Lufthansa Cargo', code: 'LH', country: 'Germany' },
  KLM: { name: 'KLM Royal Dutch', code: 'KL', country: 'Netherlands', website: 'https://www.klm.com' },
  AFR: { name: 'Air France', code: 'AF', country: 'France', website: 'https://www.airfrance.com' },
  SWR: { name: 'SWISS', code: 'LX', country: 'Switzerland', website: 'https://www.swiss.com' },
  FIN: { name: 'Finnair', code: 'AY', country: 'Finland', website: 'https://www.finnair.com' },
  THY: { name: 'Turkish Airlines', code: 'TK', country: 'Turkey', website: 'https://www.turkishairlines.com' },
  ANA: { name: 'All Nippon Airways', code: 'NH', country: 'Japan', website: 'https://www.ana.co.jp' },
  JAL: { name: 'Japan Airlines', code: 'JL', country: 'Japan', website: 'https://www.jal.co.jp' },
  CPA: { name: 'Cathay Pacific', code: 'CX', country: 'Hong Kong', website: 'https://www.cathaypacific.com' },
  SLK: { name: 'SriLankan Airlines', code: 'UL', country: 'Sri Lanka', website: 'https://www.srilankan.com' },
  BBC: { name: 'Biman Bangladesh', code: 'BG', country: 'Bangladesh' },
  RNA: { name: 'Nepal Airlines', code: 'RA', country: 'Nepal' },
  KMF: { name: 'Kam Air', code: 'RQ', country: 'Afghanistan' },
  ETH: { name: 'Ethiopian Airlines', code: 'ET', country: 'Ethiopia' },
  FDX: { name: 'FedEx Express', code: 'FX', country: 'USA' },
  UPS: { name: 'UPS Airlines', code: '5X', country: 'USA' },
  CLX: { name: 'Cargolux', code: 'CV', country: 'Luxembourg' },
  VDA: { name: 'Volga-Dnepr', code: 'VI', country: 'Russia' }
};

// ICAO Type Designator -> Human-readable commercial aircraft model
const AIRCRAFT_ICAO_MAP = {
  A20N: 'Airbus A320neo',
  A21N: 'Airbus A321neo',
  A320: 'Airbus A320-200',
  A321: 'Airbus A321-200',
  A319: 'Airbus A319',
  A332: 'Airbus A330-200',
  A333: 'Airbus A330-300',
  A339: 'Airbus A330-900neo',
  A343: 'Airbus A340-300',
  A359: 'Airbus A350-900',
  A35K: 'Airbus A350-1000',
  A388: 'Airbus A380-800',
  B38M: 'Boeing 737 MAX 8',
  B39M: 'Boeing 737 MAX 9',
  B737: 'Boeing 737-700',
  B738: 'Boeing 737-800',
  B739: 'Boeing 737-900',
  B752: 'Boeing 757-200',
  B763: 'Boeing 767-300',
  B772: 'Boeing 777-200',
  B77L: 'Boeing 777-200LR / 777F',
  B77W: 'Boeing 777-300ER',
  B788: 'Boeing 787-8 Dreamliner',
  B789: 'Boeing 787-9 Dreamliner',
  B78X: 'Boeing 787-10 Dreamliner',
  B744: 'Boeing 747-400',
  B748: 'Boeing 747-8',
  AT75: 'ATR 72-500',
  AT76: 'ATR 72-600',
  DH8D: 'De Havilland Dash 8 Q400',
  E170: 'Embraer E170',
  E190: 'Embraer E190',
  E35L: 'Embraer Legacy 650',
  GLF6: 'Gulfstream G650',
  GLEX: 'Bombardier Global Express',
  C56X: 'Cessna Citation Excel',
  B733: 'Boeing 737-300',
  B734: 'Boeing 737-400'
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

function formatDuration(minutes) {
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

function estimateBlockDurationMinutes(origin, destination) {
  if (!origin || !destination || origin.lat == null || destination.lat == null) return null;
  const distKm = getDistanceKm(origin.lat, origin.lon, destination.lat, destination.lon);
  // Realistic commercial jet block time (taxi + climb/descent + cruise ~820 km/h)
  if (distKm < 450) return Math.max(50, Math.round(35 + distKm / 10.5));
  if (distKm < 1800) return Math.round(35 + distKm / 12.6);
  return Math.round(40 + distKm / 13.6);
}

// Known real carriers operating major corridors for transparent Corridor Reference when no Fare API key is active
function getCorridorCarriers(originCode, destCode) {
  const o = AIRPORTS[originCode];
  const d = AIRPORTS[destCode];
  const isDomesticIndia = o?.country === 'India' && d?.country === 'India';

  if (isDomesticIndia) {
    return [
      { code: '6E', name: 'IndiGo', digiYatra: true, baggage: '15kg Check-in + 7kg Cabin', url: 'https://www.goindigo.in' },
      { code: 'AI', name: 'Air India', digiYatra: true, baggage: '15kg–25kg Check-in + 8kg Cabin', url: 'https://www.airindia.com' },
      { code: 'IX', name: 'Air India Express', digiYatra: true, baggage: '15kg Check-in + 7kg Cabin', url: 'https://www.airindiaexpress.com' },
      { code: 'QP', name: 'Akasa Air', digiYatra: true, baggage: '15kg Check-in + 7kg Cabin', url: 'https://www.akasaair.com' },
      { code: 'SG', name: 'SpiceJet', digiYatra: true, baggage: '15kg Check-in + 7kg Cabin', url: 'https://www.spicejet.com' }
    ];
  }

  const dest = (destCode || '').toUpperCase();
  const orig = (originCode || '').toUpperCase();
  const pair = `${orig}-${dest}`;

  if (pair.includes('DXB') || pair.includes('AUH') || pair.includes('DOH')) {
    return [
      { code: 'AI', name: 'Air India', digiYatra: true, baggage: '25kg–30kg Check-in + 8kg Cabin', url: 'https://www.airindia.com' },
      { code: '6E', name: 'IndiGo', digiYatra: true, baggage: '30kg Check-in + 7kg Cabin', url: 'https://www.goindigo.in' },
      { code: 'IX', name: 'Air India Express', digiYatra: true, baggage: '20kg–30kg Check-in + 7kg Cabin', url: 'https://www.airindiaexpress.com' },
      { code: 'EK', name: 'Emirates', digiYatra: true, baggage: '25kg–35kg Check-in + 7kg Cabin', url: 'https://www.emirates.com' },
      { code: 'QR', name: 'Qatar Airways', digiYatra: true, baggage: '25kg–30kg Check-in + 7kg Cabin', url: 'https://www.qatarairways.com' },
      { code: 'EY', name: 'Etihad Airways', digiYatra: true, baggage: '25kg–30kg Check-in + 7kg Cabin', url: 'https://www.etihad.com' }
    ];
  }

  if (pair.includes('LHR') || pair.includes('FRA') || pair.includes('CDG')) {
    return [
      { code: 'AI', name: 'Air India', digiYatra: true, baggage: '2x23kg Check-in + 8kg Cabin', url: 'https://www.airindia.com' },
      { code: 'BA', name: 'British Airways', digiYatra: false, baggage: '23kg Check-in + Cabin', url: 'https://www.britishairways.com' },
      { code: 'VS', name: 'Virgin Atlantic', digiYatra: false, baggage: '23kg Check-in + 10kg Cabin', url: 'https://www.virginatlantic.com' },
      { code: 'LH', name: 'Lufthansa', digiYatra: false, baggage: '23kg Check-in + 8kg Cabin', url: 'https://www.lufthansa.com' },
      { code: 'AF', name: 'Air France', digiYatra: false, baggage: '23kg Check-in + 12kg Cabin', url: 'https://www.airfrance.com' }
    ];
  }

  if (pair.includes('SIN') || pair.includes('BKK') || pair.includes('KUL')) {
    return [
      { code: 'AI', name: 'Air India', digiYatra: true, baggage: '25kg–30kg Check-in + 8kg Cabin', url: 'https://www.airindia.com' },
      { code: '6E', name: 'IndiGo', digiYatra: true, baggage: '20kg–30kg Check-in + 7kg Cabin', url: 'https://www.goindigo.in' },
      { code: 'SQ', name: 'Singapore Airlines', digiYatra: false, baggage: '25kg–30kg Check-in + 7kg Cabin', url: 'https://www.singaporeair.com' },
      { code: 'TG', name: 'Thai Airways', digiYatra: false, baggage: '20kg–30kg Check-in + 7kg Cabin', url: 'https://www.thaiairways.com' },
      { code: 'MH', name: 'Malaysia Airlines', digiYatra: false, baggage: '20kg–30kg Check-in + 7kg Cabin', url: 'https://www.malaysiaairlines.com' }
    ];
  }

  return [
    { code: 'AI', name: 'Air India', digiYatra: true, baggage: '2x23kg Check-in + 8kg Cabin', url: 'https://www.airindia.com' },
    { code: 'EK', name: 'Emirates', digiYatra: false, baggage: '2x23kg Check-in + 7kg Cabin', url: 'https://www.emirates.com' },
    { code: 'QR', name: 'Qatar Airways', digiYatra: false, baggage: '2x23kg Check-in + 7kg Cabin', url: 'https://www.qatarairways.com' },
    { code: 'BA', name: 'British Airways', digiYatra: false, baggage: '23kg Check-in + Cabin', url: 'https://www.britishairways.com' }
  ];
}

module.exports = {
  AIRPORTS,
  AIRLINE_ICAO_MAP,
  AIRCRAFT_ICAO_MAP,
  getDistanceKm,
  formatDuration,
  estimateBlockDurationMinutes,
  getCorridorCarriers
};
