/** Turns whatever Supabase/fetch threw into a sentence worth showing a golfer. */
export function describeError(error: unknown): string {
  // supabase-js hands back a PostgrestError as a plain object, not an `Error`, and
  // that is how every sentence an RPC raises ("That username is taken.") arrives.
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && typeof (error as { message?: unknown }).message === 'string'
        ? (error as { message: string }).message
        : null;
  if (message !== null) {
    if (/invalid login credentials/i.test(message)) return 'That email and password don’t match.';
    if (/email not confirmed/i.test(message)) return 'Confirm your email address first — check your inbox.';
    if (/user already registered/i.test(message)) return 'An account already exists for that email.';
    if (/password should be at least/i.test(message)) return 'Password must be at least 6 characters.';
    if (/network request failed|fetch failed/i.test(message)) {
      return 'No connection. Check your signal and try again.';
    }
    if (/rate limit|too many requests/i.test(message)) return 'Too many attempts. Wait a minute and retry.';
    return message;
  }
  if (typeof error === 'string') return error;
  return 'Something went wrong. Try again.';
}
