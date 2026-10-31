import type { Session, User } from '@supabase/supabase-js';
import { createContext, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as Linking from 'expo-linking';

import { fetchProfile } from '../api/profile';
import { supabase } from '../lib/supabase';
import type { UserProfile } from '../types/domain';

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  /** True until the persisted session has been read from AsyncStorage. */
  initializing: boolean;
  /**
   * True while the session came from a password-reset link. The golfer is signed
   * in, but must be shown the reset screen rather than the app.
   */
  passwordRecovery: boolean;
  /** Set when an emailed link was expired or already used. */
  linkError: string | null;
  clearLinkError: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name?: string) => Promise<{ needsConfirmation: boolean }>;
  signOut: () => Promise<void>;
  /**
   * Drops the session on this device only, without telling the server. The one
   * caller is account deletion: the user is already gone server-side, so a global
   * sign-out would only fail on a session that no longer has an owner.
   */
  forgetSession: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
};

/**
 * Where Supabase sends the browser after it has verified an emailed link.
 *
 * Both of these must also be on the project's Auth → Redirect URLs allow-list. A
 * URL that isn't on it is not rejected — Supabase silently substitutes the Site
 * URL — so a missing entry looks exactly like a link that points at localhost.
 */
const CONFIRM_REDIRECT = 'gorf://auth-callback';
const RECOVERY_REDIRECT = 'gorf://reset-password';

/**
 * Pulls the auth code out of a deep link.
 *
 * The client runs the PKCE flow with `detectSessionInUrl: false` (there is no URL
 * bar to detect anything in), so nothing turns that code into a session on its
 * own — this is the only place it happens.
 */
function parseAuthLink(url: string): { code: string | null; error: string | null; isRecovery: boolean } {
  const parsed = Linking.parse(url);
  const params = parsed.queryParams ?? {};
  const first = (value: unknown): string | null =>
    typeof value === 'string' ? value : Array.isArray(value) ? (value[0] ?? null) : null;

  return {
    code: first(params.code),
    // Expired and already-used links come back as an error, not a code.
    error: first(params.error_description) ?? first(params.error),
    isRecovery: (parsed.path ?? '').includes('reset-password'),
  };
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const loadProfile = useCallback(async (userId: string | undefined) => {
    if (!userId) {
      setProfile(null);
      return;
    }
    try {
      setProfile(await fetchProfile(userId));
    } catch {
      // A profile read failure must never wedge the app in a signed-out state;
      // the row is created by a trigger and will be there on the next focus.
      setProfile(null);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      setSession(data.session);
      void loadProfile(data.session?.user.id);
      setInitializing(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      void loadProfile(nextSession?.user.id);
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  // Emailed links land here: gorf://auth-callback?code=… after a signup
  // confirmation, gorf://reset-password?code=… after a password reset. Exchanging
  // the code produces a real session, which is what signs the golfer straight in.
  useEffect(() => {
    let cancelled = false;

    async function handleUrl(url: string | null) {
      if (!url) return;
      const { code, error, isRecovery } = parseAuthLink(url);

      if (error) {
        if (!cancelled) setLinkError(error);
        return;
      }
      if (!code) return;

      // Recovery is flagged before the exchange: the session arriving is what
      // flips the navigator, and it must already know not to show the app.
      if (isRecovery && !cancelled) setPasswordRecovery(true);

      const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
      if (cancelled) return;

      if (exchangeError) {
        // PKCE keeps the verifier on the device that started the flow, so a link
        // opened on a different phone cannot complete — say so plainly.
        setPasswordRecovery(false);
        setLinkError(
          'That link could not be opened. Links only work on the device you started from, and they expire — request a new one.',
        );
      }
    }

    void Linking.getInitialURL().then(handleUrl);
    const sub = Linking.addEventListener('url', ({ url }) => void handleUrl(url));

    return () => {
      cancelled = true;
      sub.remove();
    };
  }, []);

  const clearLinkError = useCallback(() => setLinkError(null), []);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) throw error;
  }, []);

  const signUp = useCallback(async (email: string, password: string, name?: string) => {
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        data: name ? { name: name.trim() } : undefined,
        emailRedirectTo: CONFIRM_REDIRECT,
      },
    });
    if (error) throw error;
    // No session back means the project requires email confirmation.
    return { needsConfirmation: data.session === null };
  }, []);

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    setPasswordRecovery(false);
  }, []);

  const forgetSession = useCallback(async () => {
    await supabase.auth.signOut({ scope: 'local' });
    setPasswordRecovery(false);
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: RECOVERY_REDIRECT,
    });
    if (error) throw error;
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    // The recovery session is now an ordinary one, so the app can open.
    setPasswordRecovery(false);
  }, []);

  const refreshProfile = useCallback(async () => {
    await loadProfile(session?.user.id);
  }, [loadProfile, session?.user.id]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      initializing,
      passwordRecovery,
      linkError,
      clearLinkError,
      signIn,
      signUp,
      signOut,
      forgetSession,
      sendPasswordReset,
      updatePassword,
      refreshProfile,
    }),
    [
      session,
      profile,
      initializing,
      passwordRecovery,
      linkError,
      clearLinkError,
      signIn,
      signUp,
      signOut,
      forgetSession,
      sendPasswordReset,
      updatePassword,
      refreshProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
