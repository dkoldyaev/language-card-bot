import './loopback';
import { vi } from 'vitest';

/**
 * Unit tests import the Express app, which creates Redis clients, BullMQ queues and workers at
 * module load. Against a real Redis they connect to whatever runs on the developer's machine and
 * even process leftover jobs from it, which made tests slow and flaky. Every unit test therefore
 * gets an in-memory Redis and inert queues; integration tests (vitest.e2e.config.ts) use the real ones.
 */
vi.mock('ioredis', () => {
  class FakeRedis {
    private readonly store = new Map<string, string>();

    on() {
      return this;
    }
    async get(key: string) {
      return this.store.get(key) ?? null;
    }
    async set(key: string, value: string) {
      this.store.set(key, String(value));
      return 'OK';
    }
    async del(...keys: string[]) {
      return keys.filter((key) => this.store.delete(key)).length;
    }
    async incrby(key: string, amount: number) {
      const next = Number.parseInt(this.store.get(key) ?? '0', 10) + amount;
      this.store.set(key, String(next));
      return next;
    }
    async decrby(key: string, amount: number) {
      return this.incrby(key, -amount);
    }
    async expire() {
      return 1;
    }
    async scan(_cursor: string, _match: string, pattern: string) {
      const regex = new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
      return ['0', [...this.store.keys()].filter((key) => regex.test(key))];
    }
    async quit() {
      return 'OK';
    }
    disconnect() {}
  }
  return { default: FakeRedis, Redis: FakeRedis };
});

vi.mock('bullmq', () => {
  class Queue {
    add = vi.fn(async () => ({ id: '1' }));
    addBulk = vi.fn(async (jobs: unknown[]) => jobs.map((_, index) => ({ id: String(index + 1) })));
    obliterate = vi.fn(async () => undefined);
    on() {
      return this;
    }
    async close() {}
  }
  class Worker {
    // Tests call the processor directly instead of going through Redis.
    constructor(
      readonly name: string,
      readonly processFn: (job: unknown) => Promise<unknown>
    ) {}
    on() {
      return this;
    }
    async close() {}
  }
  return { Queue, Worker };
});
