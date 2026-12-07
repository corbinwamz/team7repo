/* global api, CampusMap */

(() => {
  function initLocationPicker({ form, searchForm, queryInput, results, status, picker }) {
    const locationInput = form.elements.location;
    const latitudeInput = form.elements.latitude;
    const longitudeInput = form.elements.longitude;
    const searchButton = searchForm.querySelector('button[type="button"]');
    const canvas = picker?.querySelector('.map-canvas');
    const mapStatus = picker?.querySelector('[role="status"]');
    const openButton = picker?.querySelector('[data-open-map]');
    const centerButton = picker?.querySelector('[data-use-center]');
    const clearButton = picker?.querySelector('[data-clear-pin]');
    let map;
    let marker;

    function currentPin() {
      return CampusMap.position(latitudeInput.value, longitudeInput.value);
    }

    function refreshPin() {
      const pin = currentPin();
      if (marker) {
        if (pin) marker.position = pin;
        marker.map = pin ? map : null;
      }
      clearButton.hidden = !pin;
    }

    function selectPin(pin, message) {
      latitudeInput.value = pin.lat;
      longitudeInput.value = pin.lng;
      refreshPin();
      mapStatus.textContent = message;
    }

    if (picker) {
      refreshPin();
      if (currentPin()) mapStatus.textContent = 'This activity has a saved pin.';

      openButton.addEventListener('click', async () => {
        openButton.disabled = true;
        mapStatus.textContent = 'Loading Google Maps…';
        canvas.hidden = false;
        try {
          const pin = currentPin();
          const ready = await CampusMap.create(canvas, {
            center: pin || CampusMap.campus,
            zoom: pin ? 17 : 15,
          });
          map = ready.map;
          marker = new ready.AdvancedMarkerElement({ title: 'Activity location' });
          refreshPin();
          if (currentPin()) map.setCenter(currentPin());
          map.addListener('click', (event) => {
            if (event.placeId) event.stop();
            if (event.latLng) {
              selectPin(
                event.latLng.toJSON(),
                'Pin set. Select another spot to move it.',
              );
            }
          });
          centerButton.hidden = false;
          if ([openButton, document.body].includes(document.activeElement)) {
            centerButton.focus();
          }
          openButton.hidden = true;
          mapStatus.textContent =
            'Select a spot on the map, or pan and choose Use map center.';
        } catch {
          canvas.hidden = true;
          openButton.disabled = false;
          openButton.textContent = 'Retry map';
          mapStatus.textContent =
            'Google Maps is unavailable. You can search for a place or enter a location above.';
        }
      });

      centerButton.addEventListener('click', () => {
        selectPin(map.getCenter().toJSON(), 'Pin set at the map center.');
      });

      clearButton.addEventListener('click', () => {
        latitudeInput.value = '';
        longitudeInput.value = '';
        refreshPin();
        mapStatus.textContent = 'Pin removed.';
        (map ? centerButton : openButton).focus();
      });
    }

    function setStatus(message = '') {
      status.textContent = message;
    }

    function renderResults(places) {
      results.replaceChildren();

      if (!places.length) {
        setStatus('No places found near Rexburg. Try a different search.');
        return;
      }

      setStatus(`${places.length} place${places.length === 1 ? '' : 's'} found.`);
      for (const place of places) {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'location-result';
        button.textContent = place.name;
        button.addEventListener('click', () => {
          locationInput.value = place.address || place.name;
          latitudeInput.value = place.latitude;
          longitudeInput.value = place.longitude;
          if (picker) {
            refreshPin();
            map?.setCenter(currentPin());
            map?.setZoom(17);
            mapStatus.textContent = 'Pin set from search.';
          }
          results.replaceChildren();
          setStatus(`Selected ${place.name}.`);
          locationInput.focus();
        });

        const address = document.createElement('span');
        address.className = 'location-result-address';
        address.textContent = place.address;
        button.append(address);
        item.append(button);
        results.append(item);
      }
    }

    async function search() {
      if (searchButton.disabled) return;
      const query = queryInput.value.trim();
      results.replaceChildren();

      if (query.length < 2) {
        setStatus('Enter at least 2 characters to search.');
        queryInput.focus();
        return;
      }

      searchButton.disabled = true;
      setStatus('Searching near Rexburg...');

      try {
        const data = await api.getJson(`/api/maps/search?q=${encodeURIComponent(query)}`);
        renderResults(Array.isArray(data.places) ? data.places : []);
      } catch (error) {
        setStatus(error.message || 'Unable to search for places.');
      } finally {
        searchButton.disabled = false;
      }
    }

    searchForm.addEventListener('click', (event) => {
      if (event.target === searchButton) search();
    });
    queryInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        search();
      }
    });
  }

  globalThis.LocationPicker = Object.freeze({ init: initLocationPicker });
})();
