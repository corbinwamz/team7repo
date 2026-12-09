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
  const loginHint = document.querySelector('#feed-login-hint');
  const filters = {
    q: searchInput,
    category: document.querySelector('#filter-category'),
    location: document.querySelector('#filter-location'),
    from: document.querySelector('#filter-from'),
    to: document.querySelector('#filter-to'),
  };
  const categories = ['Social', 'Sports', 'Arts', 'Academic', 'Service', 'Other'];
  const categoryButtons = ['', ...categories].map((category) => ({
    category,
    button: document.querySelector(`#category-${category.toLowerCase() || 'all'}`),
  }));
  const advancedPanel = document.querySelector('#advanced-filters');
  const advancedStatus = document.querySelector('#advanced-filter-status');
  let latestRequest = 0;

  function updateCategoryButtons() {
    for (const { category, button } of categoryButtons)
      button.setAttribute('aria-pressed', String(filters.category.value === category));
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function createActivityCard(activity, pastLabel) {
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
    body.append(title);
    if (pastLabel) body.append(element('span', 'activity-past-badge', pastLabel));
    body.append(description, schedule);

    const footer = element('div', 'activity-footer');
    const link = element('a', '', 'View activity');
    link.href = activityUrl;
    link.setAttribute('aria-label', `View activity: ${activity.title}`);
    const arrow = element('span', '', '→');
    arrow.setAttribute('aria-hidden', 'true');
    link.append(arrow);
    footer.append(link);
    const goingCount = activity.goingCount ?? 0;
    const remaining =
      activity.capacity == null ? null : Math.max(0, activity.capacity - goingCount);
    footer.append(
      element(
        'span',
        'activity-capacity',
        activity.capacity == null
          ? `${goingCount} going · No attendance limit`
          : `${goingCount} / ${activity.capacity} going · ${remaining === 0 ? 'Full' : `${remaining} ${remaining === 1 ? 'spot' : 'spots'} left`}`,
      ),
    );
    const category = categories.includes(activity.category) ? activity.category : 'Other';
    const cover = element('div', `activity-cover cover-${category.toLowerCase()}`);
    const fallback = element('span', 'cover-category', category);
    const symbols = {
      Social: '◎',
      Sports: '◉',
      Arts: '♫',
      Academic: '✧',
      Service: '♡',
      Other: '✦',
    };
    const artwork = element('span', 'cover-artwork', symbols[category]);
    artwork.setAttribute('aria-hidden', 'true');
    cover.append(fallback, artwork);
    try {
      const url = new URL(activity.coverUrl);
      if (url.protocol === 'https:' && !url.username && !url.password) {
        const image = element('img');
        image.alt = '';
        image.loading = 'lazy';
        image.referrerPolicy = 'no-referrer';
        image.addEventListener('error', () => {
          image.hidden = true;
          artwork.hidden = false;
        });
        image.addEventListener('load', () => {
          artwork.hidden = true;
        });
        image.src = url.href;
        cover.append(image);
      }
    } catch {
      // Activities without a valid cover retain the category artwork.
    }
    article.append(cover, host, body, footer);
    return article;
  }

  function renderActivities(activities, query) {
    const now = Date.now();
    const ordered = activities.map((activity, index) => {
      const start =
        typeof activity.startsAt === 'string' && activity.startsAt.trim()
          ? Date.parse(activity.startsAt)
          : NaN;
      const end =
        typeof activity.endsAt === 'string' && activity.endsAt.trim()
          ? Date.parse(activity.endsAt)
          : NaN;
      const validStart = Number.isFinite(start);
      const validEnd = validStart && Number.isFinite(end) && end >= start;
      const past = validStart && (validEnd ? end : start) <= now;
      return {
        activity,
        index,
        start,
        group: validStart ? (past ? 1 : 0) : 2,
        pastLabel: past ? (validEnd ? 'Event ended' : 'Past event') : '',
      };
    });
    ordered.sort(
      (a, b) =>
        a.group - b.group ||
        (a.group === 2 ? 0 : a.group === 1 ? b.start - a.start : a.start - b.start) ||
        a.index - b.index,
    );
    feed.replaceChildren(
      ...ordered.map(({ activity, pastLabel }) =>
        createActivityCard(activity, pastLabel),
      ),
    );
    feed.hidden = activities.length === 0;
    emptyState.hidden = activities.length !== 0;
    emptyTitle.textContent = query ? 'No plans found' : 'A little quiet here';
    emptyMessage.textContent = query
      ? 'No activities match your search. Try another search or clear it to see everything.'
      : 'No activities yet. Start a plan and invite campus to join.';
    status.textContent = query
      ? `${activities.length} ${activities.length === 1 ? 'activity' : 'activities'} found for ${query}`
      : `${activities.length} ${activities.length === 1 ? 'activity' : 'activities'} to explore`;
  }

  function getSearchUrl() {
    const params = new URLSearchParams();
    for (const [name, input] of Object.entries(filters)) {
      const value = input.value.trim();
      if (value) params.set(name, value);
    }
    const url = new URL(globalThis.location.href);
    url.search = params.toString();
    return url;
  }

  function updateSearchActions() {
    const active = new URLSearchParams(globalThis.location.search);
    const advancedCount = ['location', 'from', 'to'].filter((name) =>
      active.get(name)?.trim(),
    ).length;
    advancedStatus.hidden = advancedCount === 0;
    advancedStatus.textContent = `${advancedCount} active`;
    updateCategoryButtons();
    form.setAttribute(
      'data-has-query',
      String(
        Object.entries(filters).some(
          ([name, input]) => input.value.trim() || active.get(name)?.trim(),
        ),
      ),
    );
  }

  for (const input of Object.values(filters))
    input.addEventListener('input', updateSearchActions);

  function restoreFilters() {
    const params = new URLSearchParams(globalThis.location.search);
    for (const [name, input] of Object.entries(filters))
      input.value = params.get(name) || '';
    advancedPanel.open = ['location', 'from', 'to'].some((name) =>
      params.get(name)?.trim(),
    );
    updateSearchActions();
  }

  function filterSummary(params) {
    const parts = [];
    if (params.get('category')) parts.push(params.get('category'));
    if (params.get('q')) parts.push(`“${params.get('q')}”`);
    if (params.get('location')) parts.push(`location “${params.get('location')}”`);
    if (params.get('from')) parts.push(`from ${params.get('from')}`);
    if (params.get('to')) parts.push(`through ${params.get('to')}`);
    return parts.join(' · ');
  }

  function validDateRange() {
    if (filters.from.value && filters.to.value && filters.from.value > filters.to.value) {
      error.textContent = 'Through date must be on or after From date.';
      advancedPanel.open = true;
      filters.to.focus?.();
      return false;
    }
    return true;
  }

  async function loadActivities() {
    const request = ++latestRequest;
    const url = getSearchUrl();
    const query = filterSummary(url.searchParams);
    error.textContent = '';
    loginHint.hidden = true;
    if (!validDateRange()) {
      feed.replaceChildren();
      feed.hidden = true;
      emptyState.hidden = true;
      status.textContent = '';
      feed.setAttribute('aria-busy', 'false');
      return;
    }
    feed.replaceChildren();
    feed.hidden = false;
    feed.setAttribute('aria-busy', 'true');
    emptyState.hidden = true;
    status.textContent = 'Loading activities…';
    try {
      const data = await api.getJson(`/activities${url.search}`);
      if (request !== latestRequest) return;
      renderActivities(Array.isArray(data.activities) ? data.activities : [], query);
    } catch (failure) {
      if (request !== latestRequest) return;
      feed.hidden = true;
      emptyState.hidden = true;
      status.textContent = '';
      if (failure.status === 401) {
        error.textContent = 'Your session has expired. Sign in to browse activities.';
        loginHint.hidden = false;
      } else {
        error.textContent =
          failure.status === 400
            ? failure.message
            : 'Unable to load activities. Use Search to try again.';
      }
    } finally {
      if (request === latestRequest) feed.setAttribute('aria-busy', 'false');
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!validDateRange()) return;
    const url = getSearchUrl();
    globalThis.history.pushState({}, '', url);
    updateSearchActions();
    loadActivities();
  });

  clearButton.addEventListener('click', () => {
    for (const input of Object.values(filters)) input.value = '';
    advancedPanel.open = false;
    const url = new URL(globalThis.location.href);
    url.search = '';
    globalThis.history.pushState({}, '', url);
    updateSearchActions();
    loadActivities();
  });

  globalThis.addEventListener('popstate', () => {
    restoreFilters();
    loadActivities();
  });

  function applyCategory(category) {
    if (!validDateRange()) return;
    filters.category.value = category;
    const url = getSearchUrl();
    globalThis.history.pushState({}, '', url);
    updateSearchActions();
    loadActivities();
  }

  for (const { category, button } of categoryButtons)
    button.addEventListener('click', () => applyCategory(category));

  restoreFilters();
  loadActivities();
})();
