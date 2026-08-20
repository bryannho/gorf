// Env the Supabase client asserts on at import time. Values are placeholders — no
// test hits the network; the sync worker takes an injected client.
process.env.EXPO_PUBLIC_SUPABASE_URL ||= 'http://localhost:54321';
process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||= 'test-anon-key';

// AsyncStorage has no native module under Jest; the package ships a mock for exactly this.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
