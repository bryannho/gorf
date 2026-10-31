import { describeError } from '../errors';

describe('describeError', () => {
  it('shows the sentence an RPC raised, which supabase-js returns as a plain object', () => {
    const postgrestError = { message: 'That username is taken.', code: 'P0001', details: null, hint: null };
    expect(describeError(postgrestError)).toBe('That username is taken.');
  });

  it('still maps the known auth errors', () => {
    expect(describeError(new Error('Invalid login credentials'))).toBe('That email and password don’t match.');
  });

  it('falls back only when there is no message at all', () => {
    expect(describeError({ code: 'P0001' })).toBe('Something went wrong. Try again.');
    expect(describeError(undefined)).toBe('Something went wrong. Try again.');
  });
});
