/* global api */
(() => {
  const form = document.getElementById('student-form');
  const status = document.getElementById('student-status');
  const save = document.getElementById('student-save');
  const retry = document.getElementById('student-retry');
  const fields = ['major', 'biography', 'interests'];
  let busy = false;
  let loaded = false;

  function controls() {
    save.disabled = busy || !loaded;
    for (const field of fields) document.getElementById(field).disabled = busy || !loaded;
    form.setAttribute('aria-busy', String(busy));
  }

  function render(user) {
    for (const field of fields) {
      const value = user[field] || '';
      document.getElementById(field).value = value;
      document.getElementById(`student-${field}`).textContent = value || 'Not added yet';
    }
  }

  async function load() {
    if (busy) return;
    busy = true;
    retry.hidden = true;
    controls();
    status.textContent = 'Loading student details…';
    try {
      const data = await api.getJson('/users/me');
      render(data.user);
      loaded = true;
      status.textContent = '';
    } catch (error) {
      status.textContent = error.message || 'Unable to load student details.';
      retry.hidden = false;
      if (error.status === 401) globalThis.location.assign('login.html');
    } finally {
      busy = false;
      controls();
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || !loaded || !form.reportValidity()) return;
    const payload = Object.fromEntries(
      fields.map((field) => [field, document.getElementById(field).value.trim()]),
    );
    busy = true;
    controls();
    status.textContent = 'Saving student details…';
    try {
      const data = await api.putJson('/users/me', payload);
      render(data.user);
      status.textContent = 'Student details saved.';
    } catch (error) {
      status.textContent =
        error.message || 'Unable to save details. Your draft is still here.';
      if (error.status === 401) globalThis.location.assign('login.html');
    } finally {
      busy = false;
      controls();
    }
  });
  retry.addEventListener('click', load);
  load();
})();
