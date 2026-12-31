import { format } from 'node:util';
import { describe, expect, it, vi } from 'vitest';
import { createLogger, logError } from '../log';
import type { LogLine } from '../types';

/** A parsed log line is a JSON object, not an array or a scalar. */
const isLogLine = (v: unknown): v is LogLine => typeof v === 'object' && v !== null && !Array.isArray(v);

const capture = (level: Parameters<typeof createLogger>[0]) => {
  const lines: LogLine[] = [];
  const write = (l: string) => {
    const parsed: unknown = JSON.parse(l);
    if (!isLogLine(parsed)) {
      throw new Error('the logger wrote a line that is not a JSON object');
    }
    lines.push(parsed);
  };

  return { lines, log: createLogger(level, write) };
};

/** Shaped like a Postgres error, with a marker wherever a row's values could appear. */
const rowError = () =>
  Object.assign(new Error('bad value MARKER'), {
    name: 'error',
    code: '23514',
    detail: 'Failing row contains (MARKER)',
  });

describe('logger', () => {
  it('writes one JSON object per line with level, time and message', () => {
    const { log, lines } = capture('info');
    log.info({ path: '/x' }, 'hello');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: 30, msg: 'hello', path: '/x' });
    expect(lines[0]?.time).toEqual(expect.any(Number));
  });
  it('accepts a plain message', () => {
    const { log, lines } = capture('info');
    log.warn('careful');
    expect(lines[0]).toMatchObject({ level: 40, msg: 'careful' });
  });
  it('drops anything below the configured level, and everything when silent', () => {
    const a = capture('warn');
    a.log.info('no');
    a.log.error('yes');
    expect(a.lines.map(l => l.msg)).toEqual(['yes']);
    const b = capture('silent');
    b.log.fatal('never');
    expect(b.lines).toEqual([]);
  });
  it('writes an error as its name and code only', () => {
    const { log, lines } = capture('error');
    log.error({ err: rowError() }, 'failed');
    expect(lines[0]?.err).toEqual({ name: 'error', code: '23514' });
    expect(JSON.stringify(lines)).not.toContain('MARKER');
  });
  it('logError writes no message, detail or stack', () => {
    const written = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    logError('saving failed', rowError());
    expect(written).toHaveBeenCalledWith('saving failed', { name: 'error', code: '23514' });
    expect(format(...(written.mock.calls[0] ?? []))).not.toContain('MARKER');
    written.mockRestore();
  });
  it('a child adds its fields to every line without changing the parent', () => {
    const { log, lines } = capture('info');
    log.child({ reqId: 'r-1' }).info('inside');
    log.info('outside');
    expect(lines[0]).toMatchObject({ reqId: 'r-1' });
    expect(lines[1]).not.toHaveProperty('reqId');
  });
});
