import { EventEmitter } from 'node:events';
import Redis from 'ioredis';

const TTL_SECONDS = 4 * 60 * 60; // une partie abandonnée disparaît d'elle-même
const PREFIX = 'quiz:';

/** Stockage en mémoire : développement local et tests uniquement. */
export class MemoryStore {
  #values = new Map();
  #hashes = new Map();
  #events = new EventEmitter().setMaxListeners(0);

  #hash(key) {
    if (!this.#hashes.has(key)) this.#hashes.set(key, new Map());
    return this.#hashes.get(key);
  }
  async get(key) { return this.#values.get(key) ?? null; }
  async setnx(key, value) {
    if (this.#values.has(key)) return false;
    this.#values.set(key, value);
    return true;
  }
  async replace(key, expected, value) {
    if (this.#values.get(key) !== expected) return false;
    this.#values.set(key, value);
    return true;
  }
  async hget(key, field) { return this.#hash(key).get(field) ?? null; }
  async hgetall(key) { return Object.fromEntries(this.#hash(key)); }
  async hlen(key) { return this.#hash(key).size; }
  async hsetnx(key, field, value) {
    if (this.#hash(key).has(field)) return false;
    this.#hash(key).set(field, value);
    return true;
  }
  async hdel(key, field) { this.#hash(key).delete(field); }
  async publish(channel, message) { this.#events.emit(channel, message); }
  async subscribe(channel, listener) {
    this.#events.on(channel, listener);
    return () => this.#events.off(channel, listener);
  }
  close() {}
}

/** Stockage partagé entre toutes les instances de la fonction Vercel. */
export class RedisStore {
  #redis;
  #subscriber;
  #listeners = new Map();

  constructor(url) {
    this.#redis = new Redis(url, { maxRetriesPerRequest: 3 });
    this.#subscriber = this.#redis.duplicate();
    for (const client of [this.#redis, this.#subscriber]) {
      client.on('error', (error) => console.error('Redis :', error.message));
    }
    this.#subscriber.on('message', (channel, message) => {
      for (const listener of this.#listeners.get(channel) ?? []) listener(message);
    });
  }

  get(key) { return this.#redis.get(PREFIX + key); }
  async setnx(key, value) {
    return (await this.#redis.set(PREFIX + key, value, 'EX', TTL_SECONDS, 'NX')) === 'OK';
  }
  /** Remplace la valeur seulement si personne ne l'a modifiée entre-temps. */
  async replace(key, expected, value) {
    const script = `if redis.call('GET', KEYS[1]) == ARGV[1] then
      redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3]) return 1 end return 0`;
    return (await this.#redis.eval(script, 1, PREFIX + key, expected, value, TTL_SECONDS)) === 1;
  }
  hget(key, field) { return this.#redis.hget(PREFIX + key, field); }
  hgetall(key) { return this.#redis.hgetall(PREFIX + key); }
  hlen(key) { return this.#redis.hlen(PREFIX + key); }
  async hsetnx(key, field, value) {
    const added = (await this.#redis.hsetnx(PREFIX + key, field, value)) === 1;
    if (added) await this.#redis.expire(PREFIX + key, TTL_SECONDS);
    return added;
  }
  async hdel(key, field) { await this.#redis.hdel(PREFIX + key, field); }
  async publish(channel, message) { await this.#redis.publish(PREFIX + channel, message); }

  async subscribe(name, listener) {
    const channel = PREFIX + name;
    if (!this.#listeners.has(channel)) this.#listeners.set(channel, new Set());
    this.#listeners.get(channel).add(listener);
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
export function createStore(env = process.env) {
  const url = env.REDIS_URL || env.KV_URL;
  if (url) return new RedisStore(url);
  return env.VERCEL ? null : new MemoryStore();
}
