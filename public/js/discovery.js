/* global api */
(() => {
  const panel = document.getElementById('activity-discovery');
  const status = document.getElementById('discovery-status');
  const error = document.getElementById('discovery-error');
  const retry = document.getElementById('discovery-retry');

  function render(name, activities) {
    const list = document.getElementById(`${name}-list`);
    list.replaceChildren();
    document.getElementById(`${name}-empty`).hidden = activities.length !== 0;
    for (const activity of activities) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = `activity.html?id=${encodeURIComponent(activity.id)}`;
      link.textContent = activity.title;
      const details = document.createElement('span');
      details.textContent = `${api.formatDate(activity.startsAt)} · ${activity.goingCount ?? 0} going`;
      item.append(link, details);
      list.append(item);
    }
  }

  async function load() {
    panel.setAttribute('aria-busy', 'true');
    retry.disabled = true;
    retry.hidden = true;
    error.textContent = '';
    status.textContent = 'Loading campus highlights…';
    try {
      const data = await api.getJson('/activities/discovery');
      for (const name of ['trending', 'upcoming'])
        render(name, Array.isArray(data[name]) ? data[name] : []);
      status.textContent = '';
    } catch (failure) {
      status.textContent = '';
      error.textContent =
        failure.status === 401
          ? 'Sign in to see campus highlights.'
          : 'Unable to load campus highlights. Please try again.';
      retry.hidden = failure.status === 401;
    } finally {
      retry.disabled = false;
      panel.setAttribute('aria-busy', 'false');
    }
  }
  retry.addEventListener('click', load);
  load();
})();
