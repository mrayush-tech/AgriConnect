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
    console.error('Weather API network error:', err);
    throw new ApiError(502, 'Weather service is not reachable right now. Try again later');
  }

  if (!res.ok) {
    const body = await res.text();
    console.error('Weather API HTTP error:', res.status, body);

    throw new ApiError(502, 'Weather service returned an error. Try again later');
  }

  return res.json();
}
