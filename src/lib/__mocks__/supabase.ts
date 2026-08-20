/**
 * Test double for the Supabase singleton.
 *
 * Unit tests never touch the network: the sync worker takes an injected `sync`
 * function, and API wrappers are mocked per-test. This exists only so importing a
 * module that transitively imports the client doesn't construct a real one
 * (which pulls in Realtime's WebSocket requirement under Node).
 */
export const supabase = {
  from: () => {
    throw new Error('supabase.from() called in a unit test — mock the api/ module instead');
  },
  rpc: () => {
    throw new Error('supabase.rpc() called in a unit test — mock the api/ module instead');
  },
  functions: {
    invoke: () => {
      throw new Error('supabase.functions.invoke() called in a unit test');
    },
  },
  auth: {
    getSession: async () => ({ data: { session: null }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
  },
};
