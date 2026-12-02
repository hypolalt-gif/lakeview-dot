const db = require('../database');
const { generateId } = require('./security');
const { broadcast } = require('../services/realtime');

function logAudit({
  actionType,
  actorId = null,
  actorDiscordId = null,
  actorName = 'System',
  targetEmployeeId = null,
  targetDiscordId = null,
  previousValue = null,
  newValue = null,
  reason = null,
  source = 'website',
  relatedRecordId = null,
  details = null
}) {
  const eventId = generateId('AUD');
  const prevStr = previousValue !== null && typeof previousValue === 'object' ? JSON.stringify(previousValue) : previousValue;
  const newStr = newValue !== null && typeof newValue === 'object' ? JSON.stringify(newValue) : newValue;
  const detailsStr = details !== null && typeof details === 'object' ? JSON.stringify(details) : details;

  try {
    db.prepare(`
      INSERT INTO audit_logs (
        event_id, action_type, actor_id, actor_discord_id, actor_name,
        target_employee_id, target_discord_id, previous_value, new_value,
        reason, source, related_record_id, details
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      eventId,
      actionType,
      actorId,
      actorDiscordId,
      actorName,
      targetEmployeeId,
      targetDiscordId,
      prevStr ?? null,
      newStr ?? null,
      reason ?? null,
      source,
      relatedRecordId ?? null,
      detailsStr ?? null
    );
    broadcast('audit:created', { eventId, actionType, actorName, relatedRecordId }, { publicOnly: false });
  } catch (err) {
    console.error('Audit log write failed:', err.message);
  }
  return eventId;
}

function createNotification({
  userId = null,
  recipientEmployeeId = null,
  recipientDiscordId = null,
  targetRole = null,
  category = 'general',
  title,
  message,
  link = null
}) {
  const notificationId = generateId('NTF');
  try {
    db.prepare(`
      INSERT INTO notifications (
        notification_id, user_id, employee_id, recipient_discord_id,
        target_role, type, title, message, link
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      notificationId,
      userId,
      recipientEmployeeId,
      recipientDiscordId,
      targetRole,
      category,
      title,
      message,
      link
    );

    broadcast('notification:created', {
      notificationId,
      employeeId: recipientEmployeeId,
      recipientDiscordId,
      targetRole,
      type: category,
      title,
      message,
      link
    }, { publicOnly: false });
  } catch (err) {
    console.error('Notification write failed:', err.message);
  }
  return notificationId;
}

module.exports = {
  logAudit,
  createNotification
};
