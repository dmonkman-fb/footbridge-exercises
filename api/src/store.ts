import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, DeleteCommand } from "@aws-sdk/lib-dynamodb";
import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import { config } from "./config.js";

/** Minimal key-value store: items are addressed by pk (partition) + sk (sort key). */
export interface Item { pk: string; sk: string; [k: string]: unknown }
type Keyed = { pk: string; sk: string };

export interface Store {
  get<T extends Keyed>(pk: string, sk: string): Promise<T | undefined>;
  put(item: Keyed & Record<string, unknown>, opts?: { ifNotExists?: boolean }): Promise<boolean>;
  query<T extends Keyed>(pk: string, skPrefix?: string): Promise<T[]>;
  delete(pk: string, sk: string): Promise<void>;
}

class DynamoStore implements Store {
  private doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region: config.region }), {
    marshallOptions: { removeUndefinedValues: true },
  });
  constructor(private table: string) {}

  async get<T extends Keyed>(pk: string, sk: string) {
    const r = await this.doc.send(new GetCommand({ TableName: this.table, Key: { pk, sk } }));
    return r.Item as T | undefined;
  }
  async put(item: Keyed & Record<string, unknown>, opts?: { ifNotExists?: boolean }) {
    try {
      await this.doc.send(new PutCommand({
        TableName: this.table,
        Item: item,
        ConditionExpression: opts?.ifNotExists ? "attribute_not_exists(pk)" : undefined,
      }));
      return true;
    } catch (e) {
      if ((e as Error).name === "ConditionalCheckFailedException") return false;
      throw e;
    }
  }
  async query<T extends Keyed>(pk: string, skPrefix?: string) {
    const out: T[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const r = await this.doc.send(new QueryCommand({
        TableName: this.table,
        KeyConditionExpression: skPrefix ? "pk = :pk AND begins_with(sk, :sk)" : "pk = :pk",
        ExpressionAttributeValues: skPrefix ? { ":pk": pk, ":sk": skPrefix } : { ":pk": pk },
        ExclusiveStartKey: start,
      }));
      out.push(...((r.Items ?? []) as T[]));
      start = r.LastEvaluatedKey;
    } while (start);
    return out;
  }
  async delete(pk: string, sk: string) {
    await this.doc.send(new DeleteCommand({ TableName: this.table, Key: { pk, sk } }));
  }
}

/** JSON-file store for local development and the demo. */
class FileStore implements Store {
  private file: string;
  private data: Record<string, Item>;
  constructor(dir: string) {
    mkdirSync(dir, { recursive: true });
    this.file = join(dir, "db.json");
    this.data = existsSync(this.file) ? JSON.parse(readFileSync(this.file, "utf8")) : {};
  }
  private save() {
    writeFileSync(this.file + ".tmp", JSON.stringify(this.data, null, 1));
    renameSync(this.file + ".tmp", this.file);
  }
  private key = (pk: string, sk: string) => `${pk}\u0000${sk}`;
  private live(i: Item | undefined) {
    const ttl = (i as Item | undefined)?.ttl as number | undefined;
    return i && (!ttl || ttl > Date.now() / 1000) ? i : undefined;
  }
  async get<T extends Keyed>(pk: string, sk: string) {
    const i = this.live(this.data[this.key(pk, sk)]);
    return i ? (structuredClone(i) as T) : undefined;
  }
  async put(item: Keyed & Record<string, unknown>, opts?: { ifNotExists?: boolean }) {
    const k = this.key(item.pk, item.sk);
    if (opts?.ifNotExists && this.live(this.data[k])) return false;
    this.data[k] = structuredClone(item);
    this.save();
    return true;
  }
  async query<T extends Keyed>(pk: string, skPrefix = "") {
    return Object.values(this.data)
      .filter((i) => this.live(i) && i.pk === pk && i.sk.startsWith(skPrefix))
      .sort((a, b) => (a.sk < b.sk ? -1 : 1))
      .map((i) => structuredClone(i) as T);
  }
  async delete(pk: string, sk: string) {
    delete this.data[this.key(pk, sk)];
    this.save();
  }
}

export const store: Store = config.mode === "aws" ? new DynamoStore(config.tableName) : new FileStore(config.localDataDir);
