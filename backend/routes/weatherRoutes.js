// import { Router } from 'express';
// import { query } from 'express-validator';
// import { validate } from '../middleware/validate.js';
// import { forecast, search, reverse } from '../controllers/weatherController.js';

// // Public: weather is not private data. The global /api rate limit applies.
// const router = Router();
// router.get('/', [
//   query('lat').isFloat({ min: -90, max: 90 }).withMessage('Latitude must be between -90 and 90'),
//   query('lon').isFloat({ min: -180, max: 180 }).withMessage('Longitude must be between -180 and 180'),
// ], validate, forecast);
// // Coordinates -> place name (city, district, state), used by "Use my location".
// router.get('/reverse', [
//   query('lat').isFloat({ min: -90, max: 90 }).withMessage('Latitude must be between -90 and 90'),
//   query('lon').isFloat({ min: -180, max: 180 }).withMessage('Longitude must be between -180 and 180'),
// ], validate, reverse);
// router.get('/search', [query('q').trim().isLength({ min: 2, max: 60 }).withMessage('Enter at least 2 letters')], validate, search);
// export default router;

// Weather from Open-Meteo (no API key).
// Check their terms before commercial use: https://open-meteo.com/en/terms

import { ApiError } from '../utils/ApiError.js';

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const TTL_MS = 10 * 60 * 1000;
const cache = new Map();

// Cache helpers
const remember = (key, value) => {
  cache.set(key, { at: Date.now(), value });

  if (cache.size > 500) {
    cache.delete(cache.keys().next().value);
  }

  return value;
};

const recall = (key) => {
  const hit = cache.get(key);
  return hit && Date.now() - hit.at < TTL_MS ? hit.value : null;
};

export const clearWeatherCache = () => cache.clear();

// Fetch JSON with detailed error logging
async function getJson(url) {
  let res;

  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(15000),
      headers: {
        'User-Agent': 'AgriConnect/1.0'
      }
    });
  } catch (err) {
    console.error('Weather API network error:', err.message);

    throw new ApiError(
      502,
      'Weather service is not reachable right now. Try again later'
    );
  }

  if (!res.ok) {
    const body = await res.text();

    console.error(
      'Weather API HTTP error:',
      res.status,
      body
    );

    throw new ApiError(
      502,
      'Weather service returned an error. Try again later'
    );
  }

  try {
    return await res.json();
  } catch (err) {
    console.error('Weather API invalid JSON:', err.message);

    throw new ApiError(
      502,
      'Weather service returned invalid data'
    );
  }
}

// Build forecast API URL
export const buildForecastUrl = (lat, lon) => {
  return `${FORECAST_URL}?${new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    timezone: 'auto',
    forecast_days: '7',

    current:
      'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m',

    daily:
      'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,et0_fao_evapotranspiration',
  })}`;
};

// General irrigation advice
export function irrigationAdvice(daily) {
  const next = (daily || []).slice(0, 3);

  if (next.length === 0) {
    return { level: 'unknown', reasons: [] };
  }

  const rain2 = next
    .slice(0, 2)
    .reduce((s, d) => s + (d.rainMm || 0), 0);

  const maxProb2 = Math.max(
    ...next.slice(0, 2).map((d) => d.rainChance ?? 0)
  );

  const rain3 = next.reduce(
    (s, d) => s + (d.rainMm || 0),
    0
  );

  const et = next
    .map((d) => d.et0Mm)
    .filter((v) => typeof v === 'number');

  const avgEt = et.length
    ? et.reduce((s, v) => s + v, 0) / et.length
    : null;

  if (maxProb2 >= 60 || rain2 >= 5) {
    return {
      level: 'hold',
      reasons: [
        {
          code: 'rainSoon',
          rainMm: Number(rain2.toFixed(1)),
          chance: maxProb2
        }
      ]
    };
  }

  if (rain3 < 2 && avgEt !== null && avgEt >= 5) {
    return {
      level: 'likely',
      reasons: [
        {
          code: 'dryHot',
          rainMm: Number(rain3.toFixed(1)),
          et0: Number(avgEt.toFixed(1))
        }
      ]
    };
  }

  return {
    level: 'normal',
    reasons: [
      {
        code: 'normal',
        rainMm: Number(rain3.toFixed(1))
      }
    ]
  };
}

// Format weather response
export function shapeForecast(raw, lat, lon) {
  const c = raw.current || {};
  const d = raw.daily || {};

  const daily = (d.time || []).map((date, i) => ({
    date,
    code: d.weather_code?.[i],
    maxC: d.temperature_2m_max?.[i],
    minC: d.temperature_2m_min?.[i],
    rainMm: d.precipitation_sum?.[i],
    rainChance: d.precipitation_probability_max?.[i],
    et0Mm: d.et0_fao_evapotranspiration?.[i],
  }));

  return {
    source: 'Open-Meteo',
    latitude: lat,
    longitude: lon,
    timezone: raw.timezone,

    current: {
      tempC: c.temperature_2m,
      feelsC: c.apparent_temperature,
      humidity: c.relative_humidity_2m,
      rainMm: c.precipitation,
      windKmh: c.wind_speed_10m,
      code: c.weather_code,
      time: c.time,
    },

    daily,
    irrigation: irrigationAdvice(daily),
  };
}

// Seven-day weather forecast
export async function getForecast(lat, lon) {
  if (
    !Number.isFinite(Number(lat)) ||
    !Number.isFinite(Number(lon)) ||
    Number(lat) < -90 ||
    Number(lat) > 90 ||
    Number(lon) < -180 ||
    Number(lon) > 180
  ) {
    throw new ApiError(400, 'Invalid weather coordinates');
  }

  const rlat = Number(Number(lat).toFixed(2));
  const rlon = Number(Number(lon).toFixed(2));

  const key = `f:${rlat},${rlon}`;

  const cached = recall(key);

  if (cached) return cached;

  const url = buildForecastUrl(rlat, rlon);

  const raw = await getJson(url);

  return remember(
    key,
    shapeForecast(raw, rlat, rlon)
  );
}

// Search cities and places
export async function searchPlaces(query) {
  const key = `g:${query.toLowerCase()}`;

  const hit = recall(key);

  if (hit) return hit;

  const url = `${GEOCODE_URL}?${new URLSearchParams({
    name: query,
    count: '6',
    language: 'en',
    countryCode: 'IN',
  })}`;

  const raw = await getJson(url);

  const places = (raw.results || []).map((r) => ({
    name: r.name,
    district: r.admin2,
    state: r.admin1,
    latitude: r.latitude,
    longitude: r.longitude,
  }));

  return remember(key, places);
}

// Reverse geocoding
const REVERSE_URL = 'https://nominatim.openstreetmap.org/reverse';

const BACKUP_REVERSE_URL =
  'https://api.bigdatacloud.net/data/reverse-geocode-client';

const clean = (v) =>
  String(v ?? '').replace(/\s+district$/i, '').trim();

export function placeLabel({ name, district, state }) {
  const seen = new Set();
  const out = [];

  for (const p of [name, district, state]) {
    const v = clean(p);
    const k = v.toLowerCase();

    if (v && !seen.has(k)) {
      seen.add(k);
      out.push(v);
    }
  }

  return out.join(', ');
}

export function placeFromNominatim(a = {}) {
  const name = clean(
    a.city ||
    a.town ||
    a.village ||
    a.municipality ||
    a.suburb ||
    a.hamlet ||
    a.city_district ||
    a.county
  );

  const district = clean(
    a.state_district ||
    a.county ||
    a.district
  );

  const state = clean(
    a.state ||
    a.union_territory ||
    a.region
  );

  if (!name && !district && !state) return null;

  return {
    name: name || district || state,
    district: district || null,
    state: state || null,
    country: clean(a.country) || null,
    label: placeLabel({ name, district, state }),
  };
}

export function placeFromBigData(r = {}) {
  const admin = Array.isArray(r.localityInfo?.administrative)
    ? r.localityInfo.administrative
    : [];

  const districtEntry =
    admin.find((x) => /district|county/i.test(String(x.description || ''))) ||
    admin.find((x) => x.adminLevel === 5);

  const name = clean(r.city || r.locality);
  const district = clean(districtEntry?.name);
  const state = clean(r.principalSubdivision);

  if (!name && !district && !state) return null;

  return {
    name: name || district || state,
    district: district || null,
    state: state || null,
    country: clean(r.countryName) || null,
    label: placeLabel({ name, district, state }),
  };
}

// GPS coordinates to city/district/state
export async function reversePlace(lat, lon) {
  const rlat = Number(lat.toFixed(3));
  const rlon = Number(lon.toFixed(3));

  const key = `r:${rlat},${rlon}`;

  const hit = recall(key);

  if (hit) return hit;

  let place = null;

  try {
    const res = await fetch(
      `${REVERSE_URL}?${new URLSearchParams({
        format: 'jsonv2',
        lat: String(rlat),
        lon: String(rlon),
        zoom: '12',
        addressdetails: '1',
        'accept-language': 'en',
      })}`,
      {
        headers: {
          'User-Agent': 'AgriConnect/1.0 (weather location lookup)',
        },
        signal: AbortSignal.timeout(8000),
      }
    );

    if (res.ok) {
      const data = await res.json();
      place = placeFromNominatim(data.address);
    }
  } catch (err) {
    console.error('Nominatim reverse geocoding error:', err.message);
  }

  if (!place) {
    try {
      const res = await fetch(
        `${BACKUP_REVERSE_URL}?${new URLSearchParams({
          latitude: String(rlat),
          longitude: String(rlon),
          localityLanguage: 'en',
        })}`,
        {
          signal: AbortSignal.timeout(8000),
        }
      );

      if (res.ok) {
        place = placeFromBigData(await res.json());
      }
    } catch (err) {
      console.error('Backup reverse geocoding error:', err.message);
    }
  }

  if (!place) {
    throw new
    const body = await res.text();
    console.error('Weather API HTTP error:', res.status, body);

    throw new ApiError(502, 'Weather service returned an error. Try again later');
  }

  return res.json();
}
