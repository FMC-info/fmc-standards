import { formatDuration } from './duration';

describe('formatDuration', () => {
  it('formats minutes as h:mm', () => {
    expect(formatDuration(90)).toBe('1:30');
    expect(formatDuration(5)).toBe('0:05');
    expect(formatDuration(600)).toBe('10:00');
  });

  it('keeps the sign and rounds to the minute', () => {
    expect(formatDuration(-75)).toBe('-1:15');
    expect(formatDuration(59.6)).toBe('1:00');
    expect(formatDuration(-0.2)).toBe('0:00');
  });
});
