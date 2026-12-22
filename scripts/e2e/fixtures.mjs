// Local-only e2e test accounts, created by seed-local.mjs on a loopback Supabase.
// These passwords exist nowhere else and never touch the hosted project.
export const USERS = [
  { key: 'tester', email: 'tester@e2e.gorf.test', password: 'e2e-Tester-pass-1', username: null, name: 'Tess Tester' },
  { key: 'sam', email: 'sam@e2e.gorf.test', password: 'e2e-Sam-pass-1', username: 'sam_e2e', name: 'Sam' },
  { key: 'jo', email: 'jo@e2e.gorf.test', password: 'e2e-Jo-pass-1', username: 'jo_e2e', name: 'Jo' },
  { key: 'doomed', email: 'doomed@e2e.gorf.test', password: 'e2e-Doomed-pass-1', username: 'doomed_e2e', name: 'Doomed' },
];
