import * as webPush from 'web-push';
import type { PushSubscription as WebPushSubscription } from 'web-push';
import { PushSubscription } from '@/lib/models';

type AttendanceNotification = {
  employee: string;
  date: string;
  status: string;
};

function vapidConfiguration() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

export async function sendAttendancePushNotifications(notifications: AttendanceNotification[]) {
  const vapid = vapidConfiguration();
  if (!vapid || !notifications.length) {
    return { enabled: Boolean(vapid), sent: 0, failed: 0, subscriptions: 0, requested: notifications.length };
  }

  webPush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  const employeeIds = [...new Set(notifications.map(notification => notification.employee))];
  const subscriptions = await PushSubscription.find({ employee: { $in: employeeIds } }).lean();
  const notificationsByEmployee = new Map(notifications.map(notification => [notification.employee, notification]));

  const results = await Promise.all(subscriptions.map(async (subscription: any) => {
    const notification = notificationsByEmployee.get(String(subscription.employee));
    if (!notification) return { sent: false, failed: false };

    const payload = JSON.stringify({
      title: 'Attendance updated',
      body: `Your attendance for ${notification.date} was marked ${notification.status}.`,
      url: '/my-attendance',
    });
    const webPushSubscription: WebPushSubscription = {
      endpoint: subscription.endpoint,
      keys: subscription.keys,
    };

    try {
      await webPush.sendNotification(webPushSubscription, payload);
      return { sent: true, failed: false };
    } catch (error) {
      const statusCode = typeof error === 'object' && error !== null && 'statusCode' in error
        ? error.statusCode
        : undefined;
      if (statusCode === 404 || statusCode === 410) {
        await PushSubscription.deleteOne({ _id: subscription._id });
      } else {
        console.error('Attendance push notification failed.', error);
      }
      return { sent: false, failed: true };
    }
  }));

  return {
    enabled: true,
    sent: results.filter(result => result.sent).length,
    failed: results.filter(result => result.failed).length,
    subscriptions: subscriptions.length,
    requested: notifications.length,
  };
}
