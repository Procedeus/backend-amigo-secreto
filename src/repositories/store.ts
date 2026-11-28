import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { MongoClient, ObjectId, type Db } from 'mongodb';
import type { AccountRecord, GroupRecord, ParticipantRecord } from '../types';

export interface DataStore {
  readonly driver: 'mongodb' | 'local-json';
  findAccountByUsername(username: string): Promise<AccountRecord | null>;
  createAccount(username: string, passwordHash: string): Promise<AccountRecord>;
  listGroups(accountId: string): Promise<GroupRecord[]>;
  createGroup(accountId: string, name: string): Promise<GroupRecord>;
  renameGroup(accountId: string, groupId: string, name: string): Promise<GroupRecord | null>;
  deleteGroup(accountId: string, groupId: string): Promise<GroupRecord | null>;
  addParticipant(
    accountId: string,
    groupId: string,
    input: { name: string; email: string }
  ): Promise<{ group: GroupRecord; participant: ParticipantRecord } | { error: 'NOT_FOUND' | 'DUPLICATE_EMAIL' }>;
  updateParticipant(
    accountId: string,
    groupId: string,
    participantId: string,
    input: { name: string; email: string }
  ): Promise<{ group: GroupRecord; participant: ParticipantRecord } | { error: 'NOT_FOUND' | 'DUPLICATE_EMAIL' }>;
  removeParticipant(
    accountId: string,
    groupId: string,
    participantId: string
  ): Promise<{ group: GroupRecord; removedId: string } | null>;
  getGroup(accountId: string, groupId: string): Promise<GroupRecord | null>;
  saveShuffledParticipants(
    accountId: string,
    groupId: string,
    participants: ParticipantRecord[]
  ): Promise<GroupRecord | null>;
}

/* ============================================================================
 * 1. MongoDB Serverless Store (Conexão cacheada em globalThis + Zero N+1)
 * ========================================================================== */

interface MongoAccountDoc {
  _id: ObjectId;
  username: string;
  passwordHash: string;
  createdAt: string;
}

interface MongoGroupDoc {
  _id: ObjectId;
  accountId: string;
  name: string;
  users: ParticipantRecord[];
  createdAt: string;
  updatedAt: string;
}

declare global {
  var __amigoSecretoMongoPromise: Promise<Db> | undefined;
}

async function getMongoDb(uri: string): Promise<Db> {
  if (!globalThis.__amigoSecretoMongoPromise) {
    const client = new MongoClient(uri, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 5000,
    });
    globalThis.__amigoSecretoMongoPromise = client.connect().then(async (connected) => {
      const db = connected.db();
      await Promise.all([
        db.collection<MongoAccountDoc>('accounts').createIndex({ username: 1 }, { unique: true }),
        db.collection<MongoGroupDoc>('groups').createIndex({ accountId: 1, createdAt: -1 }),
      ]);
      return db;
    });
  }
  return globalThis.__amigoSecretoMongoPromise;
}

function toObjectId(id: string): ObjectId | null {
  return ObjectId.isValid(id) ? new ObjectId(id) : null;
}

function mapMongoGroup(doc: MongoGroupDoc): GroupRecord {
  return {
    _id: doc._id.toHexString(),
    accountId: doc.accountId,
    name: doc.name,
    users: doc.users ?? [],
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

class MongoDataStore implements DataStore {
  readonly driver = 'mongodb' as const;
  constructor(private readonly uri: string) {}

  private async db(): Promise<Db> {
    return getMongoDb(this.uri);
  }

  async findAccountByUsername(username: string): Promise<AccountRecord | null> {
    const db = await this.db();
    const doc = await db
      .collection<MongoAccountDoc>('accounts')
      .findOne({ username: username.toLowerCase() });
    if (!doc) return null;
    return {
      _id: doc._id.toHexString(),
      username: doc.username,
      passwordHash: doc.passwordHash,
      createdAt: doc.createdAt,
    };
  }

  async createAccount(username: string, passwordHash: string): Promise<AccountRecord> {
    const db = await this.db();
    const now = new Date().toISOString();
    const _id = new ObjectId();
    const normalized = username.toLowerCase();

    await db.collection<MongoAccountDoc>('accounts').insertOne({
      _id,
      username: normalized,
      passwordHash,
      createdAt: now,
    });

    return {
      _id: _id.toHexString(),
      username: normalized,
      passwordHash,
      createdAt: now,
    };
  }

  async listGroups(accountId: string): Promise<GroupRecord[]> {
    const db = await this.db();
    const docs = await db
      .collection<MongoGroupDoc>('groups')
      .find({ accountId })
      .sort({ createdAt: -1 })
      .toArray();
    return docs.map(mapMongoGroup);
  }

  async getGroup(accountId: string, groupId: string): Promise<GroupRecord | null> {
    const oid = toObjectId(groupId);
    if (!oid) return null;
    const db = await this.db();
    const doc = await db.collection<MongoGroupDoc>('groups').findOne({ _id: oid, accountId });
    return doc ? mapMongoGroup(doc) : null;
  }

  async createGroup(accountId: string, name: string): Promise<GroupRecord> {
    const db = await this.db();
    const now = new Date().toISOString();
    const doc: MongoGroupDoc = {
      _id: new ObjectId(),
      accountId,
      name,
      users: [],
      createdAt: now,
      updatedAt: now,
    };
    await db.collection<MongoGroupDoc>('groups').insertOne(doc);
    return mapMongoGroup(doc);
  }

  async renameGroup(accountId: string, groupId: string, name: string): Promise<GroupRecord | null> {
    const oid = toObjectId(groupId);
    if (!oid) return null;
    const db = await this.db();
    const updated = await db.collection<MongoGroupDoc>('groups').findOneAndUpdate(
      { _id: oid, accountId },
      { $set: { name, updatedAt: new Date().toISOString() } },
      { returnDocument: 'after' }
    );
    return updated ? mapMongoGroup(updated) : null;
  }

  async deleteGroup(accountId: string, groupId: string): Promise<GroupRecord | null> {
    const oid = toObjectId(groupId);
    if (!oid) return null;
    const db = await this.db();
    const deleted = await db
      .collection<MongoGroupDoc>('groups')
      .findOneAndDelete({ _id: oid, accountId });
    return deleted ? mapMongoGroup(deleted) : null;
  }

  async addParticipant(
    accountId: string,
    groupId: string,
    input: { name: string; email: string }
  ) {
    const oid = toObjectId(groupId);
    if (!oid) return { error: 'NOT_FOUND' as const };
    const db = await this.db();
    const existing = await db.collection<MongoGroupDoc>('groups').findOne({ _id: oid, accountId });
    if (!existing) return { error: 'NOT_FOUND' as const };

    const normalizedEmail = input.email.toLowerCase();
    if (existing.users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
      return { error: 'DUPLICATE_EMAIL' as const };
    }

    const participant: ParticipantRecord = {
      _id: new ObjectId().toHexString(),
      name: input.name,
      email: normalizedEmail,
      gift: '',
    };

    // Ao adicionar novo membro, limpa sorteio anterior para manter integridade do ciclo
    const nextUsers = [
      ...existing.users.map((u) => ({ ...u, gift: '' })),
      participant,
    ];

    const updated = await db.collection<MongoGroupDoc>('groups').findOneAndUpdate(
      { _id: oid, accountId },
      { $set: { users: nextUsers, updatedAt: new Date().toISOString() } },
      { returnDocument: 'after' }
    );

    if (!updated) return { error: 'NOT_FOUND' as const };
    return { group: mapMongoGroup(updated), participant };
  }

  async updateParticipant(
    accountId: string,
    groupId: string,
    participantId: string,
    input: { name: string; email: string }
  ) {
    const oid = toObjectId(groupId);
    if (!oid) return { error: 'NOT_FOUND' as const };
    const db = await this.db();
    const existing = await db.collection<MongoGroupDoc>('groups').findOne({ _id: oid, accountId });
    if (!existing) return { error: 'NOT_FOUND' as const };

    const target = existing.users.find((u) => u._id === participantId);
    if (!target) return { error: 'NOT_FOUND' as const };

    const normalizedEmail = input.email.toLowerCase();
    if (
      existing.users.some(
        (u) => u._id !== participantId && u.email.toLowerCase() === normalizedEmail
      )
    ) {
      return { error: 'DUPLICATE_EMAIL' as const };
    }

    const oldName = target.name;
    const updatedParticipant: ParticipantRecord = {
      ...target,
      name: input.name,
      email: normalizedEmail,
    };

    const nextUsers = existing.users.map((u) => {
      const next = u._id === participantId ? updatedParticipant : { ...u };
      if (oldName !== input.name && next.gift === oldName) {
        next.gift = input.name;
      }
      return next;
    });

    const updated = await db.collection<MongoGroupDoc>('groups').findOneAndUpdate(
      { _id: oid, accountId },
      { $set: { users: nextUsers, updatedAt: new Date().toISOString() } },
      { returnDocument: 'after' }
    );

    if (!updated) return { error: 'NOT_FOUND' as const };
    return { group: mapMongoGroup(updated), participant: updatedParticipant };
  }

  async removeParticipant(accountId: string, groupId: string, participantId: string) {
    const oid = toObjectId(groupId);
    if (!oid) return null;
    const db = await this.db();
    const existing = await db.collection<MongoGroupDoc>('groups').findOne({ _id: oid, accountId });
    if (!existing) return null;

    if (!existing.users.some((u) => u._id === participantId)) {
      return null;
    }

    const nextUsers = existing.users
      .filter((u) => u._id !== participantId)
      .map((u) => ({ ...u, gift: '' }));

    const updated = await db.collection<MongoGroupDoc>('groups').findOneAndUpdate(
      { _id: oid, accountId },
      { $set: { users: nextUsers, updatedAt: new Date().toISOString() } },
      { returnDocument: 'after' }
    );

    return updated ? { group: mapMongoGroup(updated), removedId: participantId } : null;
  }

  async saveShuffledParticipants(
    accountId: string,
    groupId: string,
    participants: ParticipantRecord[]
  ): Promise<GroupRecord | null> {
    const oid = toObjectId(groupId);
    if (!oid) return null;
    const db = await this.db();
    const updated = await db.collection<MongoGroupDoc>('groups').findOneAndUpdate(
      { _id: oid, accountId },
      { $set: { users: participants, updatedAt: new Date().toISOString() } },
      { returnDocument: 'after' }
    );
    return updated ? mapMongoGroup(updated) : null;
  }
}

/* ============================================================================
 * 2. Local JSON Store (Zero-config para desenvolvimento e testes locais)
 * ========================================================================== */

interface LocalDatabaseSchema {
  accounts: AccountRecord[];
  groups: GroupRecord[];
}

class LocalJsonDataStore implements DataStore {
  readonly driver = 'local-json' as const;
  private memoryFallback: LocalDatabaseSchema = { accounts: [], groups: [] };
  private readonly filePath = path.join(process.cwd(), '.data', 'local-db.json');

  private async readDb(): Promise<LocalDatabaseSchema> {
    try {
      const content = await readFile(this.filePath, 'utf-8');
      return JSON.parse(content) as LocalDatabaseSchema;
    } catch {
      return this.memoryFallback;
    }
  }

  private async writeDb(data: LocalDatabaseSchema): Promise<void> {
    this.memoryFallback = data;
    try {
      await mkdir(path.dirname(this.filePath), { recursive: true });
      await writeFile(this.filePath, JSON.stringify(data, null, 2), 'utf-8');
    } catch {
      // Ambientes serverless read-only mantêm estado em memória caso MONGODB_URI não esteja definido
    }
  }

  async findAccountByUsername(username: string): Promise<AccountRecord | null> {
    const db = await this.readDb();
    return db.accounts.find((a) => a.username === username.toLowerCase()) ?? null;
  }

  async createAccount(username: string, passwordHash: string): Promise<AccountRecord> {
    const db = await this.readDb();
    const record: AccountRecord = {
      _id: randomUUID(),
      username: username.toLowerCase(),
      passwordHash,
      createdAt: new Date().toISOString(),
    };
    db.accounts.push(record);
    await this.writeDb(db);
    return record;
  }

  async listGroups(accountId: string): Promise<GroupRecord[]> {
    const db = await this.readDb();
    return db.groups
      .filter((g) => g.accountId === accountId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getGroup(accountId: string, groupId: string): Promise<GroupRecord | null> {
    const db = await this.readDb();
    return db.groups.find((g) => g._id === groupId && g.accountId === accountId) ?? null;
  }

  async createGroup(accountId: string, name: string): Promise<GroupRecord> {
    const db = await this.readDb();
    const now = new Date().toISOString();
    const group: GroupRecord = {
      _id: randomUUID(),
      accountId,
      name,
      users: [],
      createdAt: now,
      updatedAt: now,
    };
    db.groups.unshift(group);
    await this.writeDb(db);
    return group;
  }

  async renameGroup(accountId: string, groupId: string, name: string): Promise<GroupRecord | null> {
    const db = await this.readDb();
    const group = db.groups.find((g) => g._id === groupId && g.accountId === accountId);
    if (!group) return null;
    group.name = name;
    group.updatedAt = new Date().toISOString();
    await this.writeDb(db);
    return group;
  }

  async deleteGroup(accountId: string, groupId: string): Promise<GroupRecord | null> {
    const db = await this.readDb();
    const idx = db.groups.findIndex((g) => g._id === groupId && g.accountId === accountId);
    if (idx === -1) return null;
    const [removed] = db.groups.splice(idx, 1);
    await this.writeDb(db);
    return removed;
  }

  async addParticipant(
    accountId: string,
    groupId: string,
    input: { name: string; email: string }
  ) {
    const db = await this.readDb();
    const group = db.groups.find((g) => g._id === groupId && g.accountId === accountId);
    if (!group) return { error: 'NOT_FOUND' as const };

    const normalizedEmail = input.email.toLowerCase();
    if (group.users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
      return { error: 'DUPLICATE_EMAIL' as const };
    }

    const participant: ParticipantRecord = {
      _id: randomUUID(),
      name: input.name,
      email: normalizedEmail,
      gift: '',
    };

    group.users = [...group.users.map((u) => ({ ...u, gift: '' })), participant];
    group.updatedAt = new Date().toISOString();
    await this.writeDb(db);
    return { group, participant };
  }

  async updateParticipant(
    accountId: string,
    groupId: string,
    participantId: string,
    input: { name: string; email: string }
  ) {
    const db = await this.readDb();
    const group = db.groups.find((g) => g._id === groupId && g.accountId === accountId);
    if (!group) return { error: 'NOT_FOUND' as const };

    const target = group.users.find((u) => u._id === participantId);
    if (!target) return { error: 'NOT_FOUND' as const };

    const normalizedEmail = input.email.toLowerCase();
    if (
      group.users.some(
        (u) => u._id !== participantId && u.email.toLowerCase() === normalizedEmail
      )
    ) {
      return { error: 'DUPLICATE_EMAIL' as const };
    }

    const oldName = target.name;
    const updatedParticipant: ParticipantRecord = {
      ...target,
      name: input.name,
      email: normalizedEmail,
    };

    group.users = group.users.map((u) => {
      const next = u._id === participantId ? updatedParticipant : { ...u };
      if (oldName !== input.name && next.gift === oldName) {
        next.gift = input.name;
      }
      return next;
    });
    group.updatedAt = new Date().toISOString();
    await this.writeDb(db);
    return { group, participant: updatedParticipant };
  }

  async removeParticipant(accountId: string, groupId: string, participantId: string) {
    const db = await this.readDb();
    const group = db.groups.find((g) => g._id === groupId && g.accountId === accountId);
    if (!group) return null;
    if (!group.users.some((u) => u._id === participantId)) return null;

    group.users = group.users
      .filter((u) => u._id !== participantId)
      .map((u) => ({ ...u, gift: '' }));
    group.updatedAt = new Date().toISOString();
    await this.writeDb(db);
    return { group, removedId: participantId };
  }

  async saveShuffledParticipants(
    accountId: string,
    groupId: string,
    participants: ParticipantRecord[]
  ): Promise<GroupRecord | null> {
    const db = await this.readDb();
    const group = db.groups.find((g) => g._id === groupId && g.accountId === accountId);
    if (!group) return null;
    group.users = participants;
    group.updatedAt = new Date().toISOString();
    await this.writeDb(db);
    return group;
  }
}

let cachedStore: DataStore | null = null;

export function getStore(): DataStore {
  if (!cachedStore) {
    const mongoUri = process.env.MONGODB_URI || process.env.DB_CONFIG;
    cachedStore =
      mongoUri && mongoUri.trim().length > 0
        ? new MongoDataStore(mongoUri.trim())
        : new LocalJsonDataStore();
  }
  return cachedStore;
}
