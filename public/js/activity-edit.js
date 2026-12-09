/* global LocationPicker, api */

(() => {
  const activityId = api.getActivityId();
  const form = document.querySelector('#activity-edit-form');
  const errorBox = document.querySelector('#activity-error');
  const submitButton = form.querySelector('button[type="submit"]');
  const loginHint = document.querySelector('#activity-login-hint');
  let originalStartsAt = null;
  let originalLocalStartsAt = '';
  let loaded = false;
  let saving = false;
  submitButton.disabled = true;

  function toLocalDateTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';

    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  }

  function optionalNumber(value) {
    const trimmed = value.trim();
    return trimmed === '' ? null : Number(trimmed);
  }

  async function load() {
    if (!activityId) {
      errorBox.textContent = 'Invalid activity ID.';
      form.hidden = true;
      return;
    }

    try {
      const [activityData, userData] = await Promise.all([
        api.getJson(`/activities/${activityId}`),
        api.getJson('/users/me'),
      ]);

      const activity = activityData.activity;
      const user = userData.user;

      if (Number(activity.creatorId) !== Number(user.id)) {
        errorBox.textContent = 'Only the activity creator can edit this activity.';
        form.hidden = true;
        return;
      }

      form.elements.title.value = activity.title;
      originalStartsAt = activity.startsAt;
      originalLocalStartsAt = toLocalDateTime(activity.startsAt);
      form.elements.startsAt.value = originalLocalStartsAt;
      form.elements.location.value = activity.location;
      form.elements.description.value = activity.description;
      form.elements.category.value = activity.category || 'Other';
      form.elements.coverUrl.value = activity.coverUrl || '';
      form.elements.capacity.value = String(activity.capacity ?? '');
      form.elements.latitude.value = activity.latitude ?? '';
      form.elements.longitude.value = activity.longitude ?? '';
      LocationPicker.init({
        form,
        searchForm: document.querySelector('#location-search-form'),
        queryInput: document.querySelector('#location-search'),
        results: document.querySelector('#location-results'),
        status: document.querySelector('#location-search-status'),
        picker: document.querySelector('#activity-pin-picker'),
      });
      form.hidden = false;

      for (const link of document.querySelectorAll('a[href="activity.html?id=1"]')) {
        link.href = `activity.html?id=${encodeURIComponent(activityId)}`;
      }
      loaded = true;
      submitButton.disabled = false;
    } catch (error) {
      if (error.status === 401) {
        globalThis.location.assign('login.html');
        return;
      }

      errorBox.textContent = error.message || 'Unable to load activity.';
      form.hidden = true;
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!loaded || saving) return;
    saving = true;

    errorBox.textContent = '';
    loginHint.hidden = true;
    submitButton.disabled = true;
    submitButton.textContent = 'Saving…';

    try {
      const localStartsAt = form.elements.startsAt.value;
      const payload = {
        title: form.elements.title.value.trim(),
        // Keep precision and the selected DST occurrence when only other fields change.
        startsAt:
          originalStartsAt && localStartsAt === originalLocalStartsAt
            ? originalStartsAt
            : new Date(localStartsAt).toISOString(),
        location: form.elements.location.value.trim(),
        description: form.elements.description.value.trim(),
        category: form.elements.category.value,
        coverUrl: form.elements.coverUrl.value.trim() || null,
        capacity: optionalNumber(form.elements.capacity.value),
        latitude: optionalNumber(form.elements.latitude.value),
        longitude: optionalNumber(form.elements.longitude.value),
      };

      await api.putJson(`/activities/${activityId}`, payload);
      globalThis.location.assign(`activity.html?id=${encodeURIComponent(activityId)}`);
    } catch (error) {
      errorBox.textContent = error.message || 'Unable to save activity.';
      if (error.status === 401) {
        errorBox.textContent =
          'Your session has expired. Your changes are still here. Sign in, then try saving again.';
        loginHint.hidden = false;
      }
    } finally {
      saving = false;
      submitButton.disabled = false;
      submitButton.textContent = 'Save changes';
    }
  });

  load();
})();
