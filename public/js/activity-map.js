/* global api, CampusMap */

(() => {
  const canvas = document.querySelector('#activity-map-canvas');
  const status = document.querySelector('#activity-map-status');
  const section = document.querySelector('#mapped-activities');
  const list = document.querySelector('#activity-map-list');

  function activityItem(activity) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = `activity.html?id=${encodeURIComponent(activity.id)}`;
    link.textContent = activity.title;
    const details = document.createElement('small');
    details.textContent = `${activity.location} · ${api.formatDate(activity.startsAt)}`;
    item.append(link, details);
    return item;
  }

  async function renderMap(groups) {
    canvas.hidden = false;
    status.textContent = 'Loading Google Maps…';
    const locations = [...groups.values()];
    const { map, AdvancedMarkerElement, InfoWindow, LatLngBounds } =
      await CampusMap.create(canvas, { center: locations[0].position });
    const bounds = new LatLngBounds();
    const info = new InfoWindow();

    for (const { position, activities } of locations) {
      bounds.extend(position);
      const marker = new AdvancedMarkerElement({
        map,
        position,
        title:
          activities.length === 1
            ? activities[0].title
            : `${activities.length} activities here`,
        gmpClickable: true,
      });
      marker.addEventListener('gmp-click', () => {
        const popup = document.createElement('ul');
        popup.className = 'activity-map-popup';
        popup.append(...activities.map(activityItem));
        info.setContent(popup);
        info.open({ map, anchor: marker, shouldFocus: true });
      });
    }

    if (locations.length > 1) map.fitBounds(bounds, 52);
    status.textContent = '';
  }

  async function load() {
    let activities;
    try {
      ({ activities } = await api.getJson('/activities'));
    } catch (error) {
      if (error.status === 401) globalThis.location.assign('login.html');
      else
        status.textContent = 'Could not load activities. Refresh the page to try again.';
      return;
    }

    const groups = new Map();
    for (const activity of activities) {
      const position = CampusMap.position(activity.latitude, activity.longitude);
      if (!position) continue;

      const key = `${position.lat},${position.lng}`;
      if (!groups.has(key)) groups.set(key, { position, activities: [] });
      groups.get(key).activities.push(activity);
      list.append(activityItem(activity));
    }

    if (!groups.size) {
      status.textContent = 'No activities have a map pin yet.';
      return;
    }

    section.hidden = false;
    try {
      await renderMap(groups);
    } catch {
      canvas.hidden = true;
      status.textContent =
        'Google Maps is unavailable. You can still open activities from the list.';
    }
  }

  load();
})();
