/* global api */

(() => {
  const campus = { lat: 43.826, lng: -111.789 };

  function position(latitude, longitude) {
    if (
      [latitude, longitude].some((value) => value == null || String(value).trim() === '')
    ) {
      return null;
    }

    const lat = Number(latitude);
    const lng = Number(longitude);
    return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
  }

  async function create(canvas, options = {}) {
    const { browserApiKey, mapId } = await api.request('/api/maps/config', {
      signal: AbortSignal.timeout(10000),
    });
    const script = document.createElement('script');
    let timer;
    let tilesListener;
    let finished = false;

    try {
      return await new Promise((resolve, reject) => {
        const fail = () => reject(new Error('Google Maps is unavailable'));
        timer = setTimeout(fail, 15000);
        globalThis.gm_authFailure = fail;

        async function initialize() {
          const maps = globalThis.google.maps;
          const [{ Map, InfoWindow }, { AdvancedMarkerElement }, { LatLngBounds }] =
            await Promise.all([
              maps.importLibrary('maps'),
              maps.importLibrary('marker'),
              maps.importLibrary('core'),
            ]);
          if (finished) return;
          const map = new Map(canvas, {
            center: campus,
            zoom: 15,
            mapId,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: false,
            ...options,
          });
          tilesListener = maps.event.addListenerOnce(map, 'tilesloaded', () => {
            resolve({ map, InfoWindow, AdvancedMarkerElement, LatLngBounds });
          });
        }

        if (globalThis.google?.maps?.importLibrary) {
          initialize().catch(reject);
        } else {
          globalThis.initCampusMap = () => initialize().catch(reject);
          const url = new URL('https://maps.googleapis.com/maps/api/js');
          url.search = new URLSearchParams({
            key: browserApiKey,
            callback: 'initCampusMap',
            loading: 'async',
            v: 'quarterly',
          });
          script.src = url.href;
          script.async = true;
          script.addEventListener('error', fail, { once: true });
          document.head.append(script);
        }
      });
    } catch (error) {
      canvas.replaceChildren();
      throw error;
    } finally {
      finished = true;
      clearTimeout(timer);
      tilesListener?.remove();
      script.remove();
      delete globalThis.initCampusMap;
      delete globalThis.gm_authFailure;
    }
  }

  globalThis.CampusMap = Object.freeze({ campus, create, position });
})();
