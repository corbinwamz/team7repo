/* global api, CampusMap */

(() => {
  const activityId = api.getActivityId();

  const activityError = document.querySelector('#activity-error');
  const title = document.querySelector('#activity-title');
  const when = document.querySelector('#activity-when');
  const location = document.querySelector('#activity-location');
  const host = document.querySelector('#activity-host');
  const description = document.querySelector('#activity-description');
  const ownerActions = document.querySelector('#owner-actions');
  const editLink = ownerActions.querySelector('a');
  const deleteButton = document.querySelector('#delete-activity');

  const attendeeCount = document.querySelector('#attendee-count');
  const attendeeList = document.querySelector('#attendee-list');
  const attendToggle = document.querySelector('#attend-toggle');
  const attendanceError = document.querySelector('#attendance-error');
  const attendanceStatus = document.querySelector('#attendance-status');
  const capacityMessage = document.querySelector('#attendance-capacity');
  const attendanceRetry = document.querySelector('#attendance-retry');

  const commentList = document.querySelector('#comment-list');
  const commentForm = document.querySelector('#comment-form');
  const commentError = document.querySelector('#comment-error');
  const commentStatus = document.querySelector('#comment-status');
  const commentsRetry = document.querySelector('#comments-retry');
  const commentSubmit = commentForm.querySelector('button[type="submit"]');
  const loginHint = document.querySelector('#activity-login-hint');

  const map = document.querySelector('#activity-map');
  const mapStatus = document.querySelector('#activity-map-status');
  const directions = document.querySelector('#activity-directions');

  let currentUser = null;
  let currentUserGoing = false;
  let activityReady = false;
  let attendanceReady = false;
  let attendanceBusy = false;
  let activityFull = false;
  let commentBusy = false;
  let activityDeleting = false;
  let latestCommentsRequest = 0;

  ownerActions.hidden = true;

  function updateControls() {
    attendToggle.disabled =
      !activityReady ||
      !attendanceReady ||
      attendanceBusy ||
      (!currentUserGoing && activityFull);
    commentSubmit.disabled = !activityReady || commentBusy;
    if (commentForm.elements?.message)
      commentForm.elements.message.disabled = !activityReady || commentBusy;
    deleteButton.disabled = !activityReady || activityDeleting;
  }
  updateControls();

  function interactionError(error, fallback) {
    if (error.status === 401) {
      loginHint.hidden = false;
      return 'Your session has expired. Sign in in a new tab, then try again.';
    }
    return error.message || fallback;
  }

  function setError(element, message = '') {
    element.textContent = message;
  }

  function goToLogin() {
    globalThis.location.assign('login.html');
  }

  async function loadCurrentUser() {
    try {
      const data = await api.getJson('/users/me');
      currentUser = data.user || null;
    } catch {
      currentUser = null;
    }
  }

  function mapsUrl({ lat, lng }) {
    const destination = encodeURIComponent(`${lat},${lng}`);
    const googleUrl = `https://www.google.com/maps/dir/?api=1&destination=${destination}`;
    const { userAgent } = navigator;

    if (/Android/i.test(userAgent)) {
      // Let Android choose the installed app registered for a location.
      const location = `0,0?q=${destination}`;
      if (/Chrome\//i.test(userAgent)) {
        return `intent:${location}#Intent;scheme=geo;S.browser_fallback_url=${encodeURIComponent(googleUrl)};end`;
      }
      return `geo:${location}`;
    }

    if (/iPhone|iPad|iPod|Macintosh/i.test(userAgent)) {
      return `https://maps.apple.com/directions?destination=${destination}`;
    }

    return googleUrl;
  }

  async function renderMap(activity) {
    const position =
      activity.latitude != null && activity.longitude != null
        ? CampusMap.position(activity.latitude, activity.longitude)
        : null;
    if (!position) {
      mapStatus.textContent = 'No map location provided.';
      return;
    }

    directions.href = mapsUrl(position);
    directions.hidden = false;
    mapStatus.textContent = 'Loading map…';
    map.hidden = false;

    try {
      const { map: activityMap, AdvancedMarkerElement } = await CampusMap.create(map, {
        center: position,
        zoom: 17,
        clickableIcons: false,
      });
      new AdvancedMarkerElement({
        map: activityMap,
        position,
        title: activity.location,
      });
      mapStatus.textContent = '';
    } catch {
      map.hidden = true;
      mapStatus.textContent = `Map unavailable. Location: ${activity.location}`;
    }
  }

  function renderActivity(activity) {
    title.textContent = activity.title;
    when.textContent = api.formatDate(activity.startsAt);
    location.textContent = activity.location;
    host.textContent =
      activity.creatorName?.trim() || activity.creatorUsername?.trim() || 'Unknown host';
    description.textContent = activity.description;

    editLink.href = `activity-edit.html?id=${encodeURIComponent(activity.id)}`;

    ownerActions.hidden =
      !currentUser || Number(currentUser.id) !== Number(activity.creatorId);

    renderMap(activity);
  }

  function renderAttendance(attendance) {
    currentUserGoing = Boolean(attendance.currentUserGoing);
    const count = attendance.goingCount ?? attendance.attendees?.length ?? 0;
    activityFull = Boolean(attendance.isFull);
    attendeeCount.textContent = `${count} going`;
    capacityMessage.textContent =
      attendance.capacity == null
        ? 'No attendance limit.'
        : `${count} of ${attendance.capacity} spots filled. ${activityFull ? 'This activity is full.' : `${attendance.remainingSpots} ${attendance.remainingSpots === 1 ? 'spot' : 'spots'} left.`}`;
    attendanceStatus.textContent = count === 0 ? 'No one has joined yet.' : '';

    attendeeList.replaceChildren(
      ...(attendance.attendees || []).map((attendee) => {
        const li = document.createElement('li');
        li.textContent = attendee.name?.trim() || 'Unknown attendee';
        return li;
      }),
    );

    attendToggle.textContent = currentUserGoing
      ? "Can't make it"
      : activityFull
        ? 'Activity full'
        : "I'm Going";
    updateControls();
  }

  function renderComments(comments) {
    const nodes = new Map();
    const rendered = comments.map((comment) => {
      const authorName = comment.authorName?.trim() || comment.authorUsername?.trim();
      const li = document.createElement('li');
      li.className = 'comment';

      const head = document.createElement('div');
      head.className = 'comment-head';

      const initial = document.createElement('span');
      initial.className = 'comment-avatar comment-avatar-initial';
      initial.textContent = authorName?.charAt(0)?.toUpperCase() || '?';
      initial.setAttribute('aria-hidden', 'true');
      if (comment.authorAvatarUrl) {
        const avatar = document.createElement('img');
        avatar.className = 'comment-avatar';
        avatar.src = comment.authorAvatarUrl;
        avatar.alt = '';
        avatar.loading = 'lazy';
        initial.hidden = true;
        avatar.addEventListener('error', () => {
          avatar.hidden = true;
          initial.hidden = false;
        });
        head.append(avatar);
      }
      head.append(initial);

      const author = document.createElement('strong');
      author.textContent = authorName || 'Unknown author';

      const timestamp = document.createElement('span');
      timestamp.className = 'muted small';
      timestamp.textContent = api.formatDate(comment.createdAt);

      const message = document.createElement('p');
      message.textContent = comment.message;

      head.append(author, timestamp);
      li.append(head, message);
      if (currentUser && Number(currentUser.id) === Number(comment.authorId)) {
        const actions = document.createElement('div');
        actions.className = 'comment-actions';
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'btn-link';
        edit.textContent = 'Edit';
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'btn-link comment-delete';
        remove.textContent = 'Delete';
        const status = document.createElement('p');
        status.className = 'small';
        status.setAttribute('role', 'status');
        const url = `/activities/${activityId}/comments/${encodeURIComponent(comment.id)}`;
        edit.addEventListener('click', () => {
          if (edit.disabled || !activityReady) return;
          edit.disabled = true;
          const form = document.createElement('form');
          form.className = 'comment-edit-form';
          const input = document.createElement('textarea');
          input.value = comment.message;
          input.required = true;
          input.maxLength = 2000;
          input.setAttribute('aria-label', 'Edit your comment');
          const save = document.createElement('button');
          save.type = 'submit';
          save.className = 'btn';
          save.textContent = 'Save changes';
          const cancel = document.createElement('button');
          cancel.type = 'button';
          cancel.className = 'btn btn-secondary';
          cancel.textContent = 'Cancel';
          const buttons = document.createElement('div');
          buttons.className = 'comment-actions';
          buttons.append(save, cancel);
          form.append(input, buttons);
          message.hidden = true;
          actions.hidden = true;
          status.textContent = '';
          li.append(form);
          input.focus();
          function closeEditor() {
            form.remove();
            message.hidden = false;
            actions.hidden = false;
            edit.disabled = false;
          }
          cancel.addEventListener('click', () => {
            status.textContent = '';
            closeEditor();
            edit.focus();
          });
          form.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (save.disabled) return;
            if (!input.value.trim()) {
              status.textContent = 'Enter a comment before saving.';
              return;
            }
            save.disabled = true;
            cancel.disabled = true;
            input.disabled = true;
            status.textContent = 'Saving…';
            try {
              const data = await api.putJson(url, { message: input.value.trim() });
              comment.message = data.comment.message;
              message.textContent = comment.message;
              closeEditor();
              status.textContent = 'Comment updated.';
              edit.focus();
            } catch (error) {
              status.textContent = interactionError(error, 'Unable to save comment.');
            } finally {
              save.disabled = false;
              cancel.disabled = false;
              input.disabled = false;
            }
          });
        });
        remove.addEventListener('click', async () => {
          if (remove.disabled || !activityReady) return;
          if (!globalThis.confirm('Delete this comment? This cannot be undone.')) return;
          edit.disabled = true;
          remove.disabled = true;
          status.textContent = 'Deleting…';
          try {
            await api.deleteRequest(url);
            li.remove();
            await loadComments('Comment deleted.');
            commentForm.elements.message.focus();
          } catch (error) {
            status.textContent = interactionError(error, 'Unable to delete comment.');
            edit.disabled = false;
            remove.disabled = false;
          }
        });
        actions.append(edit, remove);
        li.append(actions, status);
      }
      const reply = document.createElement('button');
      reply.type = 'button';
      reply.className = 'btn-link comment-reply';
      reply.textContent = 'Reply';
      reply.setAttribute('aria-label', `Reply to ${authorName || 'Unknown author'}`);
      reply.addEventListener('click', () => {
        if (reply.disabled || !activityReady) return;
        if (!currentUser) {
          goToLogin();
          return;
        }
        reply.disabled = true;
        const form = document.createElement('form');
        form.className = 'comment-edit-form';
        const label = document.createElement('label');
        label.textContent = `Reply to ${authorName || 'Unknown author'}`;
        const input = document.createElement('textarea');
        input.required = true;
        input.maxLength = 2000;
        input.id = `reply-${comment.id}`;
        label.htmlFor = input.id;
        input.placeholder = 'Write a reply…';
        const buttons = document.createElement('div');
        buttons.className = 'comment-actions';
        const send = document.createElement('button');
        send.type = 'submit';
        send.className = 'btn';
        send.textContent = 'Post reply';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'btn btn-secondary';
        cancel.textContent = 'Cancel';
        const status = document.createElement('p');
        status.className = 'small';
        status.setAttribute('role', 'status');
        buttons.append(send, cancel);
        form.append(label, input, buttons, status);
        li.append(form);
        input.focus();
        cancel.addEventListener('click', () => {
          form.remove();
          reply.disabled = false;
          reply.focus();
        });
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          if (send.disabled) return;
          if (!input.value.trim()) {
            status.textContent = 'Enter a reply before posting.';
            return;
          }
          send.disabled = true;
          cancel.disabled = true;
          input.disabled = true;
          status.textContent = 'Posting…';
          try {
            await api.postJson(
              `/activities/${activityId}/comments/${encodeURIComponent(comment.parentId || comment.id)}/replies`,
              { message: input.value.trim() },
            );
            // Clear the composer immediately after success, even if refreshing fails.
            form.remove();
            reply.disabled = false;
            await loadComments('Reply posted.');
          } catch (error) {
            status.textContent = interactionError(error, 'Unable to post reply.');
          } finally {
            send.disabled = false;
            cancel.disabled = false;
            input.disabled = false;
          }
        });
      });
      li.append(reply);
      nodes.set(Number(comment.id), li);
      return li;
    });
    const roots = [];
    comments.forEach((comment, index) => {
      const parent = comment.parentId && nodes.get(Number(comment.parentId));
      if (parent) {
        let replies = parent.querySelector('.comment-replies');
        if (!replies) {
          replies = document.createElement('ul');
          replies.className = 'comment-replies';
          replies.setAttribute('aria-label', 'Replies');
          parent.append(replies);
        }
        replies.append(rendered[index]);
      } else {
        roots.push(rendered[index]);
      }
    });
    commentList.replaceChildren(...roots);
  }

  async function loadActivity() {
    const data = await api.getJson(`/activities/${activityId}`);
    renderActivity(data.activity);
  }

  async function loadAttendance() {
    if (!activityReady) return;
    attendanceReady = false;
    attendanceRetry.disabled = true;
    attendanceStatus.textContent = 'Loading attendance…';
    setError(attendanceError);
    updateControls();
    try {
      const data = await api.getJson(`/activities/${activityId}/attendance`);
      attendanceReady = true;
      attendanceRetry.hidden = true;
      renderAttendance(data.attendance);
    } catch (error) {
      attendanceStatus.textContent = '';
      setError(attendanceError, interactionError(error, 'Unable to load attendance.'));
      attendanceRetry.hidden = false;
    } finally {
      attendanceRetry.disabled = false;
      updateControls();
    }
  }

  async function loadComments(successMessage = '') {
    if (!activityReady) return;
    const request = ++latestCommentsRequest;
    commentsRetry.disabled = true;
    commentStatus.textContent = 'Loading discussion…';
    setError(commentError);
    try {
      const data = await api.getJson(`/activities/${activityId}/comments`);
      if (request !== latestCommentsRequest) return;
      const comments = Array.isArray(data.comments) ? data.comments : [];
      renderComments(comments);
      commentStatus.textContent =
        successMessage ||
        (comments.length ? '' : 'No comments yet. Start the discussion.');
      commentsRetry.hidden = true;
    } catch (error) {
      if (request !== latestCommentsRequest) return;
      commentStatus.textContent = successMessage;
      setError(
        commentError,
        successMessage
          ? `${successMessage} Unable to refresh discussion. Retry loading to see the latest comments.`
          : interactionError(error, 'Unable to load discussion.'),
      );
      commentsRetry.hidden = false;
    } finally {
      if (request === latestCommentsRequest) commentsRetry.disabled = false;
    }
  }

  attendanceRetry.addEventListener('click', () => {
    if (!attendanceRetry.disabled) loadAttendance();
  });
  commentsRetry.addEventListener('click', () => {
    if (!commentsRetry.disabled) loadComments();
  });

  attendToggle.addEventListener('click', async () => {
    if (attendToggle.disabled || !activityReady || !attendanceReady || attendanceBusy)
      return;
    if (!currentUser) {
      goToLogin();
      return;
    }

    attendanceBusy = true;
    updateControls();
    setError(attendanceError);

    try {
      const data = currentUserGoing
        ? await api.deleteRequest(`/activities/${activityId}/attendance`)
        : await api.postJson(`/activities/${activityId}/attendance`, {});

      renderAttendance(data.attendance);
    } catch (error) {
      if (error.status === 409) await loadAttendance();
      setError(attendanceError, interactionError(error, 'Unable to update attendance.'));
    } finally {
      attendanceBusy = false;
      updateControls();
    }
  });

  commentForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!activityReady || commentBusy) return;
    setError(commentError);

    if (!currentUser) {
      goToLogin();
      return;
    }

    const textarea = commentForm.elements.message;
    const message = textarea.value.trim();
    if (!message) return;

    commentBusy = true;
    updateControls();

    try {
      await api.postJson(`/activities/${activityId}/comments`, { message });
      textarea.value = '';
      await loadComments('Comment posted.');
    } catch (error) {
      setError(commentError, interactionError(error, 'Unable to post comment.'));
    } finally {
      commentBusy = false;
      updateControls();
    }
  });

  deleteButton.addEventListener('click', async () => {
    if (!activityReady || activityDeleting) return;
    if (!globalThis.confirm('Delete this activity? This cannot be undone.')) return;

    activityDeleting = true;
    updateControls();
    setError(activityError);

    try {
      await api.deleteRequest(`/activities/${activityId}`);
      globalThis.location.assign('index.html');
    } catch (error) {
      setError(activityError, interactionError(error, 'Unable to delete activity.'));
      activityDeleting = false;
      updateControls();
    }
  });

  async function init() {
    if (!activityId) {
      setError(activityError, 'Invalid activity ID.');
      title.textContent = 'Activity not found';
      attendanceStatus.textContent = '';
      commentStatus.textContent = '';
      return;
    }

    try {
      await loadCurrentUser();
      await loadActivity();
      activityReady = true;
      updateControls();
    } catch (error) {
      setError(activityError, error.message || 'Unable to load this activity.');
      title.textContent = 'Unable to load activity';
      ownerActions.hidden = true;
      attendanceStatus.textContent = '';
      commentStatus.textContent = '';
      return;
    }
    await Promise.all([loadAttendance(), loadComments()]);
  }

  init();
})();
