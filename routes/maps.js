const express = require('express');

const { StaticMapParameterError, buildStaticMapUrl } = require('../services/staticMap');
const {
  searchPlaces,
  PlaceSearchConfigurationError,
  PlaceSearchParameterError,
  PlaceSearchProviderError,
} = require('../services/placeSearch');

function createMapsRouter({
  apiKey = process.env.GOOGLE_MAPS_API_KEY,
  browserApiKey = process.env.GOOGLE_MAPS_BROWSER_API_KEY,
  mapId = process.env.GOOGLE_MAPS_MAP_ID,
  fetchImpl = fetch,
} = {}) {
  const router = express.Router();

  router.get('/config', (_req, res) => {
    if (!browserApiKey || browserApiKey === apiKey) {
      return res.status(503).json({ error: 'Interactive maps are unavailable' });
    }

    return res.json({ browserApiKey, mapId: mapId || 'DEMO_MAP_ID' });
  });

  router.get('/search', async (req, res, next) => {
    try {
      const places = await searchPlaces({
        apiKey,
        query: req.query.q,
        fetchImpl,
      });

      return res.json({ places });
    } catch (error) {
      if (
        error instanceof PlaceSearchConfigurationError ||
        error instanceof PlaceSearchParameterError ||
        error instanceof PlaceSearchProviderError
      ) {
        return res.status(error.statusCode).json({ error: error.message });
      }

      return next(error);
    }
  });

  router.get('/static', async (req, res, next) => {
    if (!apiKey) {
      return res.status(503).json({ error: 'Static maps are unavailable' });
    }

    try {
      const imageUrl = buildStaticMapUrl({
        apiKey,
        latitude: req.query.lat,
        longitude: req.query.lng,
        zoom: req.query.zoom,
        width: req.query.width,
        height: req.query.height,
        scale: req.query.scale,
        mapType: req.query.maptype,
        label: req.query.label,
      });

      const response = await fetchImpl(imageUrl, {
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        return res
          .status(502)
          .json({ error: 'Google Maps could not create the map image' });
      }

      const contentType = response.headers.get('content-type') || 'image/png';
      if (!/^image\/(png|jpeg|gif)(?:;|$)/i.test(contentType)) {
        return res
          .status(502)
          .json({ error: 'Google Maps returned an invalid image response' });
      }

      const image = Buffer.from(await response.arrayBuffer());
      res.set('Cache-Control', 'public, max-age=300');
      return res.type(contentType).send(image);
    } catch (error) {
      if (error instanceof StaticMapParameterError) {
        return res.status(400).json({ error: error.message });
      }

      if (error.name === 'TimeoutError' || error.name === 'AbortError') {
        return res.status(504).json({ error: 'Google Maps took too long to respond' });
      }

      if (error instanceof TypeError) {
        return res
          .status(502)
          .json({ error: 'Google Maps could not create the map image' });
      }

      return next(error);
    }
  });

  return router;
}

module.exports = createMapsRouter;
