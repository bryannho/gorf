const { withEntitlementsPlist } = require('expo/config-plugins');

/**
 * Drops the `aps-environment` entitlement that `expo-widgets` writes unconditionally.
 *
 * The Live Activity here is entirely local (live-activity-spec.md §2): the score only
 * changes while the golfer is tapping it into a foregrounded app, so there is no push
 * token to register and no server to send one. `enablePushNotifications` is left off
 * and the Info.plist flag it controls is correctly `false` — but the plugin writes the
 * entitlement anyway, regardless of that setting.
 *
 * Left in place it would ask Apple for a Push Notifications capability the app never
 * uses, which either fails signing on an App ID that does not have it or quietly adds
 * one that does nothing. This runs after `expo-widgets` and takes it back out.
 *
 * Delete this plugin the day push-to-start is wanted — the entitlement is required then.
 *
 * **It must stay listed BEFORE `expo-widgets` in app.json.** Entitlement mods run in
 * reverse registration order, so being registered first is what makes this one run
 * last, after the key it is here to remove has actually been written. Registered
 * after `expo-widgets` it runs against an empty plist and silently does nothing.
 */
module.exports = function withoutPushEntitlement(config) {
  return withEntitlementsPlist(config, (mod) => {
    delete mod.modResults['aps-environment'];
    return mod;
  });
};
