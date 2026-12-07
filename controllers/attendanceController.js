const { validationResult } = require('express-validator');
const Activity = require('../models/activity');
const Attendance = require('../models/attendance');

function validationFailure(req, res) {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;

  res.status(400).json({
    error: 'Invalid activity ID',
    details: errors.array().map(({ path, msg }) => ({
      field: path,
      message: msg,
    })),
  });
  return true;
}

function attendanceResponse(attendees, userId, activity) {
  const currentUserGoing = Boolean(
    userId && attendees.some((attendee) => Number(attendee.userId) === Number(userId)),
  );
  const capacity = activity.capacity ?? null;
  const remainingSpots =
    capacity === null ? null : Math.max(0, capacity - attendees.length);

  return {
    goingCount: attendees.length,
    currentUserGoing,
    attendees,
    capacity,
    remainingSpots,
    isFull: remainingSpots === 0,
  };
}

async function ensureActivityExists(activityId) {
  return Activity.findById(activityId);
}

async function getAttendance(req, res, next) {
  if (validationFailure(req, res)) return;

  try {
    const activity = await ensureActivityExists(req.params.id);
    if (!activity) {
      return res.status(404).json({ error: 'Activity not found' });
    }

    const attendees = await Attendance.listByActivity(req.params.id);
    return res.json({
      attendance: attendanceResponse(attendees, req.session?.userId, activity),
    });
  } catch (err) {
    return next(err);
  }
}

async function joinActivity(req, res, next) {
  if (validationFailure(req, res)) return;

  try {
    const activity = await ensureActivityExists(req.params.id);
    if (!activity) {
      return res.status(404).json({ error: 'Activity not found' });
    }

    await Attendance.setGoing(req.params.id, req.session.userId);
    // Read fresh capacity after the transactional mutation; it may have changed
    // while this request waited for the activity lock.
    return getAttendance(req, res, next);
  } catch (err) {
    if (err.code === 'ACTIVITY_FULL') {
      return res.status(409).json({ error: 'This activity is full' });
    }
    if (err.code === '23503' || err.code === 'ACTIVITY_NOT_FOUND') {
      return res.status(404).json({ error: 'Activity not found' });
    }
    return next(err);
  }
}

async function withdrawFromActivity(req, res, next) {
  if (validationFailure(req, res)) return;

  try {
    const activity = await ensureActivityExists(req.params.id);
    if (!activity) {
      return res.status(404).json({ error: 'Activity not found' });
    }

    await Attendance.setWithdrawn(req.params.id, req.session.userId);
    return getAttendance(req, res, next);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getAttendance,
  joinActivity,
  withdrawFromActivity,
};
