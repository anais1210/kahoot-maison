import { EventEmitter } from 'node:events';
import { Redis } from 'ioredis';

const TTL_SECONDS = 4 * 60 * 60; // une partie abandonnée disparaît d'elle-même
const PREFIX = 'quiz:';

type Listener = (message: string) => void;
type Unsubscribe = () => Promise<void>;

export interface Store {
  get(key: string): Promise<string | null>;
  /** Écrit seulement si la clé n'existe pas encore. */
  setnx(key: string, value: string): Promise<boolean>;
  /** Remplace la valeur seulement si personne ne l'a modifiée entre-temps. */
  replace(key: string, expected: string, value: string): Promise<boolean>;
  hget(key: string, field: string): Promise<string | null>;
  hgetall(key: string): Promise<Record<string, string>>;
  hlen(key: string): Promise<number>;
  hsetnx(key: string, field: string, value: string): Promise<boolean>;
  hdel(key: string, field: string): Promise<void>;
  publish(channel: string, message: string): Promise<void>;
  subscribe(channel: string, listener: Listener): Promise<Unsubscribe>;
  close(): void;
}

/** Stockage en mémoire : développement local et tests uniquement. */
export class MemoryStore implements Store {
  #values = new Map<string, string>();
  #hashes = new Map<string, Map<string, string>>();
  #events = new EventEmitter().setMaxListeners(0);

  #hash(key: string) {
    let hash = this.#hashes.get(key);
    if (!hash) this.#hashes.set(key, (hash = new Map()));
    return hash;
  }
  async get(key: string) { return this.#values.get(key) ?? null; }
  async setnx(key: string, value: string) {
    if (this.#values.has(key)) return false;
    this.#values.set(key, value);
    return true;
  }
  async replace(key: string, expected: string, value: string) {
    if (this.#values.get(key) !== expected) return false;
    this.#values.set(key, value);
    return true;
  }
  async hget(key: string, field: string) { return this.#hash(key).get(field) ?? null; }
  async hgetall(key: string) { return Object.fromEntries(this.#hash(key)); }
  async hlen(key: string) { return this.#hash(key).size; }
  async hsetnx(key: string, field: string, value: string) {
    if (this.#hash(key).has(field)) return false;
    this.#hash(key).set(field, value);
    return true;
  }
  async hdel(key: string, field: string) { this.#hash(key).delete(field); }
  async publish(channel: string, message: string) { this.#events.emit(channel, message); }
  async subscribe(channel: string, listener: Listener) {
    this.#events.on(channel, listener);
    return async () => { this.#events.off(channel, listener); };
  }
  close() {}
}

/** Stockage partagé entre toutes les instances de la fonction Vercel. */
export class RedisStore implements Store {
  #redis: Redis;
  #subscriber: Redis;
  #listeners = new Map<string, Set<Listener>>();

  constructor(url: string) {
    this.#redis = new Redis(url, { maxRetriesPerRequest: 3 });
    this.#subscriber = this.#redis.duplicate();
    for (const client of [this.#redis, this.#subscriber]) {
      client.on('error', (error) => console.error('Redis :', error.message));
    }
    this.#subscriber.on('message', (channel, message) => {
      for (const listener of this.#listeners.get(channel) ?? []) listener(message);
    });
  }

  get(key: string) { return this.#redis.get(PREFIX + key); }
  async setnx(key: string, value: string) {
    return (await this.#redis.set(PREFIX + key, value, 'EX', TTL_SECONDS, 'NX')) === 'OK';
  }
  async replace(key: string, expected: string, value: string) {
    const script = `if redis.call('GET', KEYS[1]) == ARGV[1] then
      redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3]) return 1 end return 0`;
    return (await this.#redis.eval(script, 1, PREFIX + key, expected, value, TTL_SECONDS)) === 1;
  }
  hget(key: string, field: string) { return this.#redis.hget(PREFIX + key, field); }
  hgetall(key: string) { return this.#redis.hgetall(PREFIX + key); }
  hlen(key: string) { return this.#redis.hlen(PREFIX + key); }
  async hsetnx(key: string, field: string, value: string) {
    const added = (await this.#redis.hsetnx(PREFIX + key, field, value)) === 1;
    if (added) await this.#redis.expire(PREFIX + key, TTL_SECONDS);
    return added;
  }
  async hdel(key: string, field: string) { await this.#redis.hdel(PREFIX + key, field); }
  async publish(channel: string, message: string) { await this.#redis.publish(PREFIX + channel, message); }

  async subscribe(name: string, listener: Listener) {
    const channel = PREFIX + name;
    let current = this.#listeners.get(channel);
    if (!current) this.#listeners.set(channel, (current = new Set()));
    current.add(listener);
    const unsubscribe = async () => {
      const listeners = this.#listeners.get(channel);
      listeners?.delete(listener);
      if (listeners?.size === 0) {
        this.#listeners.delete(channel);
        await this.#subscriber.unsubscribe(channel);
      }
    };
    try {
      await this.#subscriber.subscribe(channel);
    } catch (error) {
      this.#listeners.get(channel)?.delete(listener);
      throw error;
    }
    return unsubscribe;
  }
  close() {
    this.#redis.disconnect();
    this.#subscriber.disconnect();
  }
}

/** Renvoie null sur Vercel si Redis n'est pas configuré. */
export function createStore(env: NodeJS.ProcessEnv = process.env): Store | null {
  const url = env.REDIS_URL || env.KV_URL;
  if (url) return new RedisStore(url);
  return env.VERCEL ? null : new MemoryStore();
}
