import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Stores each saved circuit as <dataDir>/circuits/<uuid>.json. Writes are atomic (temp file + rename). */
export class CircuitRepository {
  constructor(dataDir) {
    this.dir = path.join(dataDir, 'circuits');
    this.queues = new Map(); // id -> tail of that record's write chain
  }

  /** Runs fn after every earlier write to the same id has finished. */
  serialize(id, fn) {
    const prev = this.queues.get(id) || Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => {});
    this.queues.set(id, tail);
    tail.then(() => { if (this.queues.get(id) === tail) this.queues.delete(id); });
    return run;
  }

  static isValidId(id) { return typeof id === 'string' && UUID.test(id); }

  fileFor(id) { return path.join(this.dir, `${id}.json`); }

  async list() {
    let files;
    try { files = await fs.readdir(this.dir); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
    const items = [];
    for (const f of files.filter((n) => n.endsWith('.json'))) {
      try {
        const { id, name, createdAt, updatedAt } = JSON.parse(await fs.readFile(path.join(this.dir, f), 'utf8'));
        items.push({ id, name, createdAt, updatedAt });
      } catch { /* skip unreadable files */ }
    }
    return items.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  async get(id) {
    if (!CircuitRepository.isValidId(id)) return null;
    try { return JSON.parse(await fs.readFile(this.fileFor(id), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  }

  async create({ name, circuit }) {
    const now = new Date().toISOString();
    const record = { id: randomUUID(), name, createdAt: now, updatedAt: now, circuit };
    await this.write(record);
    return record;
  }

  /** Last write wins; writes to one record are applied one at a time. */
  update(id, { name, circuit }) {
    return this.serialize(id, async () => {
      const existing = await this.get(id);
      if (!existing) return null;
      const record = { ...existing, name, circuit, updatedAt: new Date().toISOString() };
      await this.write(record);
      return record;
    });
  }

  remove(id) {
    if (!CircuitRepository.isValidId(id)) return Promise.resolve(false);
    return this.serialize(id, async () => {
      try { await fs.unlink(this.fileFor(id)); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; }
    });
  }

  async write(record) {
    await fs.mkdir(this.dir, { recursive: true });
    const tmp = `${this.fileFor(record.id)}.${process.pid}.${randomUUID()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(record, null, 2));
    await fs.rename(tmp, this.fileFor(record.id));
  }
}
