import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { registerPushToken, unregisterPushToken } from '../api/push';

/**
 * Push, for group invites only (B3.1). The Live Activity stays local and never uses it.
 *
 * Permission is asked at two moments, both of which explain themselves: the first time
 * the golfer sends an invite, and the first time they accept a friend request ("so
 * friends can invite you to rounds"). Never at launch. Saying no is fine — the invite
 * bar still works whenever the app is open; push only adds "noticed with the app
 * closed".
 */

/** The token this device registered this session, so sign-out can take it back. */
let registeredToken: string | null = null;

/**
 * While the app is open the invite bar is already showing, so a banner on top of it
 * would be the same news twice. It still goes into Notification Centre.
 */
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: false,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

async function register(): Promise<void> {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Group invites',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  // The project id comes from app.json's `extra.eas.projectId`.
  const { data: token } = await Notifications.getExpoPushTokenAsync();
  if (token === registeredToken) return;
  await registerPushToken(token, Platform.OS);
  registeredToken = token;
}

/**
 * Registers this device for invite pushes.
 *
 *   `prompt: false` — on launch: refreshes the token only if permission was already
 *                     granted. Never shows a dialog.
 *   `prompt: true`  — at one of the two moments above: asks if the golfer hasn't been
 *                     asked yet. iOS only ever shows the dialog once; after that this
 *                     just reads the answer.
 *
 * Never throws: push is a nicety on top of the bar, and a simulator (which has no push
 * token) or a refusal must not break the action that triggered it.
 */
export async function ensurePushRegistration({ prompt }: { prompt: boolean }): Promise<void> {
  try {
    let { status, canAskAgain } = await Notifications.getPermissionsAsync();
    if (status !== 'granted' && prompt && canAskAgain) {
      ({ status } = await Notifications.requestPermissionsAsync());
    }
    if (status !== 'granted') return;
    await register();
  } catch (e) {
    console.warn('push registration skipped', e);
  }
}

/** On sign-out: this phone stops receiving the departing golfer's invites. */
export async function unregisterThisDevice(): Promise<void> {
  const token = registeredToken;
  if (!token) return;
  registeredToken = null;
  try {
    await unregisterPushToken(token);
  } catch (e) {
    console.warn('push token not removed', e);
  }
}

/** The `gorf://invite/<id>` a tapped notification carries, if it is one of ours. */
export function urlFromResponse(response: Notifications.NotificationResponse | null | undefined): string | null {
  const data: unknown = response?.notification.request.content.data;
  if (data && typeof data === 'object' && 'url' in data && typeof data.url === 'string') return data.url;
  return null;
}

export { Notifications };
