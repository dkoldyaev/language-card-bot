import { describe, expect, it } from 'vitest';
import { createSseParser } from './sse';

const collect = (chunks: string[]) => {
  const events: string[] = [];
  const parser = createSseParser((data) => events.push(data));
  for (const chunk of chunks) parser.push(chunk);
  return events;
};

describe('createSseParser', () => {
  it('emits one event per blank-line-terminated block', () => {
    expect(collect(['id: 1\ndata: {"a":1}\n\nid: 2\ndata: {"b":2}\n\n'])).toEqual(['{"a":1}', '{"b":2}']);
  });

  it('reassembles an event split across chunks, even inside a line', () => {
    expect(collect(['data: {"type":"quiz', '_card","id"', ':7}\n', '\n'])).toEqual(['{"type":"quiz_card","id":7}']);
  });

  it('waits for the terminating blank line before emitting', () => {
    expect(collect(['data: {"a":1}\n'])).toEqual([]);
  });

  it('joins multi-line data and accepts CRLF line endings', () => {
    expect(collect(['data: first\r\ndata: second\r\n\r\n'])).toEqual(['first\nsecond']);
  });

  it('ignores comments and other fields', () => {
    expect(collect([': keep-alive\n\nevent: update\nretry: 1000\ndata:x\n\n'])).toEqual(['x']);
  });
});
