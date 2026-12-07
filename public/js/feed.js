/* global api */

(() => {
  const form = document.querySelector('#search-form');
  const searchInput = form.querySelector('input[name="q"]');
  const clearButton = document.querySelector('#clear-search');
  const feed = document.querySelector('#activity-feed');
  const emptyState = document.querySelector('#feed-empty');
  const emptyMessage = emptyState.querySelector('p');
  const emptyTitle = emptyState.querySelector('h3');
  const error = document.querySelector('#feed-error');
  const status = document.querySelector('#feed-status');
  let latestRequest = 0;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function createActivityCard(activity) {
    const article = element('article', 'card activity-card');
    const activityUrl = `activity.html?id=${encodeURIComponent(activity.id)}`;
    const hostName =
      activity.creatorName?.trim() || activity.creatorUsername?.trim() || 'Unknown host';
    const host = element('div', 'activity-host');
    const initial = element(
      'span',
      'host-initial',
      Array.from(hostName)[0].toUpperCase(),
    );
    initial.setAttribute('aria-hidden', 'true');
    const hostCopy = element('div', 'host-copy');
    hostCopy.append(
      element('strong', 'host-name', hostName),
      element('span', 'host-caption', 'Hosting a campus activity'),
    );
    host.append(initial, hostCopy);

    const body = element('div', 'activity-body');
    const title = element('h2');
    const titleLink = element('a', '', activity.title);
    titleLink.href = activityUrl;
    title.append(titleLink);
    const description = element('p', 'activity-description', activity.description);

    const schedule = element('div', 'activity-schedule');
    const badge = element('div', 'date-badge');
    badge.setAttribute('aria-hidden', 'true');
    const date = new Date(activity.startsAt);
    const validDate = activity.startsAt && !Number.isNaN(date.getTime());
    badge.append(
      element(
        'span',
        'date-month',
        validDate ? date.toLocaleDateString(undefined, { month: 'short' }) : 'DATE',
      ),
      element('span', 'date-day', validDate ? String(date.getDate()) : '—'),
    );
    const scheduleCopy = element('div', 'schedule-copy');
    const when = element(
      'time',
      '',
      validDate ? api.formatDate(activity.startsAt) : 'Date unavailable',
    );
    if (validDate) when.dateTime = date.toISOString();
    const location = element(
      'p',
      'activity-location',
      activity.location || 'Location to be announced',
    );
    scheduleCopy.append(when, location);
    schedule.append(badge, scheduleCopy);
    body.append(title, description, schedule);

    const footer = element('div', 'activity-footer');
    const link = element('a', '', 'View activity');
    link.href = activityUrl;
    link.setAttribute('aria-label', `View activity: ${activity.title}`);
    const arrow = element('span', '', '→');
    arrow.setAttribute('aria-hidden', 'true');
    link.append(arrow);
    footer.append(link);
    article.append(host, body, footer);
    return article;
  }

  function renderActivities(activities, query) {
    feed.replaceChildren(...activities.map(createActivityCard));
    feed.hidden = activities.length === 0;
    emptyState.hidden = activities.length !== 0;
    emptyTitle.textContent = query ? 'No plans found' : 'A little quiet here';
    emptyMessage.textContent = query
      ? 'No activities match your search. Try another search or clear it to see everything.'
      : 'No activities yet. Start a plan and invite campus to join.';
    status.textContent = query
      ? `${activities.length} ${activities.length === 1 ? 'activity' : 'activities'} found for “${query}”`
      : `${activities.length} ${activities.length === 1 ? 'activity' : 'activities'} to explore`;
  }

  function getSearchUrl() {
    const params = new URLSearchParams();
    const query = searchInput.value.trim();
    if (query) params.set('q', query);
    const url = new URL(globalThis.location.href);
    url.search = params.toString();
    return url;
  }

  function updateSearchActions() {
    const activeQuery = new URLSearchParams(globalThis.location.search).get('q') || '';
    form.setAttribute(
      'data-has-query',
      String(Boolean(searchInput.value.trim() || activeQuery.trim())),
    );
  }

  searchInput.addEventListener('input', updateSearchActions);

  async function loadActivities() {
    const request = ++latestRequest;
    const url = getSearchUrl();
    const query = url.searchParams.get('q') || '';
    error.textContent = '';
    feed.replaceChildren();
    feed.hidden = false;
    feed.setAttribute('aria-busy', 'true');
    emptyState.hidden = true;
    status.textContent = 'Loading activities…';
    try {
      const data = await api.getJson(`/activities${url.search}`);
      if (request !== latestRequest) return;
      renderActivities(Array.isArray(data.activities) ? data.activities : [], query);
    } catch {
      if (request !== latestRequest) return;
      feed.hidden = true;
      emptyState.hidden = true;
      status.textContent = '';
      error.textContent = 'Unable to load activities. Use Search to try again.';
    } finally {
      if (request === latestRequest) feed.setAttribute('aria-busy', 'false');
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const url = getSearchUrl();
    globalThis.history.pushState({}, '', url);
    updateSearchActions();
    loadActivities();
  });

  clearButton.addEventListener('click', () => {
    searchInput.value = '';
    const url = new URL(globalThis.location.href);
    url.search = '';
    globalThis.history.pushState({}, '', url);
    updateSearchActions();
    loadActivities();
  });

  globalThis.addEventListener('popstate', () => {
    searchInput.value = new URLSearchParams(globalThis.location.search).get('q') || '';
    updateSearchActions();
    loadActivities();
  });

  searchInput.value = new URLSearchParams(globalThis.location.search).get('q') || '';
  updateSearchActions();
  loadActivities();
})();
