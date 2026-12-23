import { newerGeometry, type CourseGeometry, type GeometryStatus } from '../courseGeometry';

const map = (status: GeometryStatus, courseId = 'encino'): CourseGeometry => ({
  courseId,
  status,
  fetchedAt: null,
  holes: {},
});

describe('newerGeometry', () => {
  it('keeps the map already here when the server could not get one', () => {
    const have = map('OK');
    expect(newerGeometry(have, map('ERROR'))).toBe(have);
  });

  it('takes any real answer, including that nobody has mapped the course', () => {
    const empty = map('EMPTY');
    expect(newerGeometry(map('OK'), empty)).toBe(empty);
  });

  it('replaces an earlier failure', () => {
    const fresh = map('OK');
    expect(newerGeometry(map('ERROR'), fresh)).toBe(fresh);
  });

  it("takes a failure over nothing, or over another course's map", () => {
    const failed = map('ERROR');
    expect(newerGeometry(null, failed)).toBe(failed);
    expect(newerGeometry(map('OK', 'balboa'), failed)).toBe(failed);
  });
});
