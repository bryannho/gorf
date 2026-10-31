import { buildMessages, chunk, deadTokens, inviteBody, inviteUrl, type ClaimedInvite } from '../messages';

const invite = (over: Partial<ClaimedInvite> = {}): ClaimedInvite => ({
  invite_id: '11111111-1111-4111-8111-111111111111',
  invitee_id: '22222222-2222-4222-8222-222222222222',
  inviter_label: 'Jo',
  course_name: 'Rancho Park',
  tokens: ['ExponentPushToken[a]'],
  ...over,
});

describe('inviteBody', () => {
  it('reads like the spec: "Jo invited you to play Rancho Park"', () => {
    expect(inviteBody('Jo', 'Rancho Park')).toBe('Jo invited you to play Rancho Park');
  });

  it('never prints a blank name or course', () => {
    expect(inviteBody(null, 'Rancho Park')).toBe('A friend invited you to play Rancho Park');
    expect(inviteBody('  ', null)).toBe('A friend invited you to play');
  });
});

describe('buildMessages', () => {
  it('sends one message per device, deep-linking to the invite', () => {
    const messages = buildMessages([
      invite({ tokens: ['ExponentPushToken[a]', 'ExponentPushToken[b]', 'ExponentPushToken[a]'] }),
    ]);
    expect(messages.map((m) => m.to)).toEqual(['ExponentPushToken[a]', 'ExponentPushToken[b]']);
    expect(messages[0]?.data).toEqual({
      url: 'gorf://invite/11111111-1111-4111-8111-111111111111',
      inviteId: '11111111-1111-4111-8111-111111111111',
    });
    expect(messages[0]?.body).toBe('Jo invited you to play Rancho Park');
  });

  it('sends nothing to a golfer with no registered device', () => {
    expect(buildMessages([invite({ tokens: [] }), invite({ tokens: null })])).toEqual([]);
  });
});

describe('chunk', () => {
  it('splits into Expo-sized batches', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 100)).toEqual([]);
  });
});

describe('deadTokens', () => {
  it('picks out the devices Expo says are gone, by position', () => {
    const messages = buildMessages([invite({ tokens: ['ExponentPushToken[a]', 'ExponentPushToken[b]'] })]);
    expect(
      deadTokens(messages, [
        { status: 'ok' },
        { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } },
      ]),
    ).toEqual(['ExponentPushToken[b]']);
    expect(deadTokens(messages, [{ status: 'error', details: { error: 'MessageRateExceeded' } }])).toEqual([]);
  });
});

it('inviteUrl is the gorf scheme', () => {
  expect(inviteUrl('abc')).toBe('gorf://invite/abc');
});
