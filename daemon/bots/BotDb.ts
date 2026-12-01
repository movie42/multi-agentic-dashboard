import { mkdirSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import type { AskThread, AskTurn } from "../../src/common/bots/ask.ts";
import { SEGMENT_CAUSES, type BotSegment, type MessageRole, type SegmentCause, type ThreadSearchHit } from "../../src/common/bots/thread.ts";

const SNIPPET_SIDE = 36;
const SEARCH_LIMIT = 50;
/** Trigram matching needs three characters; shorter words are matched as plain text instead. */
const TRIGRAM = 3;

/** Each entry moves the schema one version up; `PRAGMA user_version` records how far a file has come. */
const MIGRATIONS: readonly string[] = [
  `CREATE TABLE segments (
     id TEXT PRIMARY KEY,
     bot_id TEXT NOT NULL,
     file TEXT NOT NULL UNIQUE,
     started_at INTEGER NOT NULL,
     ended_at INTEGER NOT NULL,
     cause TEXT NOT NULL,
     first_prompt TEXT,
     title TEXT,
     handoff TEXT,
     read_bytes INTEGER NOT NULL DEFAULT 0,
     file_mtime REAL NOT NULL DEFAULT 0
   );
   CREATE INDEX segments_bot ON segments (bot_id, started_at);
   CREATE TABLE messages (
     seq INTEGER PRIMARY KEY,
     id TEXT NOT NULL UNIQUE,
     segment_id TEXT NOT NULL,
     bot_id TEXT NOT NULL,
     at INTEGER,
     role TEXT NOT NULL,
     text TEXT NOT NULL
   );
   CREATE INDEX messages_segment ON messages (segment_id, seq);
   CREATE VIRTUAL TABLE messages_fts USING fts5 (text, content = 'messages', content_rowid = 'seq', tokenize = 'trigram');
   CREATE TRIGGER messages_added AFTER INSERT ON messages BEGIN
     INSERT INTO messages_fts (rowid, text) VALUES (new.seq, new.text);
   END;
   CREATE TRIGGER messages_removed AFTER DELETE ON messages BEGIN
     INSERT INTO messages_fts (messages_fts, rowid, text) VALUES ('delete', old.seq, old.text);
   END;`,
  `CREATE TABLE asks (
     id TEXT PRIMARY KEY,
     bot_id TEXT NOT NULL,
     segment_id TEXT NOT NULL,
     message_id TEXT NOT NULL,
     quote TEXT NOT NULL,
     session_id TEXT NOT NULL,
     conclusion TEXT,
     sent_at INTEGER,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE INDEX asks_bot ON asks (bot_id, created_at);
   CREATE TABLE ask_turns (
     ask_id TEXT NOT NULL,
     seq INTEGER NOT NULL,
     question TEXT NOT NULL,
     answer TEXT,
     error TEXT,
     asked_at INTEGER NOT NULL,
     answered_at INTEGER,
     PRIMARY KEY (ask_id, seq)
   );
   CREATE TABLE bot_workers (
     session_id TEXT PRIMARY KEY,
     bot_id TEXT NOT NULL,
     label TEXT NOT NULL,
     card_id TEXT,
     cwd TEXT NOT NULL,
     prompt TEXT NOT NULL,
     started_at INTEGER NOT NULL
   );
   CREATE INDEX bot_workers_bot ON bot_workers (bot_id, started_at);`,
];

/** A conversation as stored, with how far its transcript has been read. */
export interface SegmentRow extends BotSegment {
  botId: string;
  file: string;
  /** The first message, when the daemon opened the conversation with a handoff. */
  handoff: string | null;
  readBytes: number;
  fileMtime: number;
}

export interface MessageRow {
  /** The chat's own id for the message, so threads and reports attach to what the screen shows. */
  id: string;
  segmentId: string;
  botId: string;
  at: number | null;
  role: MessageRole;
  text: string;
}

type Row = Record<string, unknown>;

/** A side-question thread as stored, with the one-off Claude session that answers it. */
export interface StoredAsk {
  botId: string;
  sessionId: string;
  thread: AskThread;
}

/** Who a bot handed work to: the conductor session, what it was called and what it was asked to do. */
export interface BotWorker {
  sessionId: string;
  botId: string;
  label: string;
  cardId: string | null;
  cwd: string;
  prompt: string;
  startedAt: number;
}
type SqliteValue = string | number | null;

/** The part of bun:sqlite's Database (and node:sqlite's DatabaseSync, which matches it) that the store uses. */
interface SqliteStatement {
  run(...params: SqliteValue[]): unknown;
  get(...params: SqliteValue[]): unknown;
  all(...params: SqliteValue[]): unknown[];
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

function isSqliteDatabase(value: unknown): value is SqliteDatabase {
  return typeof value === "object" && value !== null && ["exec", "prepare", "close"].every((name) => typeof Reflect.get(value, name) === "function");
}

/**
 * The daemon runs on bun and opens the file with bun:sqlite. Tests run under Node (vitest), where the same
 * calls go to node:sqlite; the two drivers take and return the same shapes for everything used here.
 */
function openSqlite(file: string): SqliteDatabase {
  const onBun = Reflect.get(globalThis, "Bun") !== undefined;
  const driver: unknown = createRequire(import.meta.url)(onBun ? "bun:sqlite" : "node:sqlite");
  const open = typeof driver === "object" && driver !== null ? Reflect.get(driver, onBun ? "Database" : "DatabaseSync") : null;
  if (typeof open !== "function") throw new Error(`No SQLite driver in ${onBun ? "bun:sqlite" : "node:sqlite"}.`);
  const db: unknown = Reflect.construct(open, [file]);
  if (!isSqliteDatabase(db)) throw new Error("The SQLite driver returned something unexpected.");
  return db;
}

function rowOf(value: unknown): Row | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}

function rowsOf(values: unknown[]): Row[] {
  return values.flatMap((value) => {
    const row = rowOf(value);
    return row ? [row] : [];
  });
}

const text = (row: Row, key: string): string => {
  const value = row[key];
  return typeof value === "string" ? value : "";
};
const textOrNull = (row: Row, key: string): string | null => {
  const value = row[key];
  return typeof value === "string" ? value : null;
};
const numberOf = (row: Row, key: string): number => {
  const value = row[key];
  return typeof value === "number" ? value : typeof value === "bigint" ? Number(value) : 0;
};
const numberOrNull = (row: Row, key: string): number | null => (row[key] === null || row[key] === undefined ? null : numberOf(row, key));
const causeOf = (row: Row): SegmentCause => SEGMENT_CAUSES.find((cause) => cause === row.cause) ?? "other";
const ROLES: readonly MessageRole[] = ["person", "bot", "notice"];
const roleOf = (row: Row): MessageRole => ROLES.find((role) => role === row.role) ?? "notice";

function segmentOf(row: Row): SegmentRow {
  return {
    id: text(row, "id"),
    botId: text(row, "bot_id"),
    file: text(row, "file"),
    startedAt: numberOf(row, "started_at"),
    endedAt: numberOf(row, "ended_at"),
    cause: causeOf(row),
    firstPrompt: textOrNull(row, "first_prompt"),
    title: textOrNull(row, "title"),
    handoff: textOrNull(row, "handoff"),
    readBytes: numberOf(row, "read_bytes"),
    fileMtime: numberOf(row, "file_mtime"),
  };
}

function snippetOf(body: string, terms: string[]): string {
  const flat = body.replace(/\s+/g, " ").trim();
  const at = Math.max(0, Math.min(...terms.map((term) => flat.indexOf(term)).filter((index) => index >= 0), flat.length));
  const start = Math.max(0, at - SNIPPET_SIDE);
  const end = Math.min(flat.length, at + (terms[0]?.length ?? 0) + SNIPPET_SIDE);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end)}${end < flat.length ? "…" : ""}`;
}

const likeEscape = (term: string) => `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

/**
 * A bot's conversations, messages and search index in one SQLite file in the data folder, opened with bun:sqlite.
 * Only the daemon opens it; the dashboard reads it through the daemon's API.
 */
export class BotDb {
  readonly #db: SqliteDatabase;

  private constructor(db: SqliteDatabase) {
    this.#db = db;
  }

  static open(file: string): BotDb {
    mkdirSync(path.dirname(file), { recursive: true });
    const db = openSqlite(file);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000; PRAGMA foreign_keys = ON;");
    const version = numberOf(rowOf(db.prepare("PRAGMA user_version").get()) ?? {}, "user_version");
    MIGRATIONS.slice(version).forEach((migration, index) => {
      db.exec("BEGIN");
      try {
        db.exec(migration);
        db.exec(`PRAGMA user_version = ${version + index + 1}`);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        db.close();
        throw error;
      }
    });
    return new BotDb(db);
  }

  close(): void {
    this.#db.close();
  }

  saveSegment(segment: SegmentRow): void {
    this.#db
      .prepare(
        `INSERT INTO segments (id, bot_id, file, started_at, ended_at, cause, first_prompt, title, handoff, read_bytes, file_mtime)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET ended_at = excluded.ended_at, title = excluded.title, first_prompt = excluded.first_prompt,
           read_bytes = excluded.read_bytes, file_mtime = excluded.file_mtime`,
      )
      .run(segment.id, segment.botId, segment.file, segment.startedAt, segment.endedAt, segment.cause, segment.firstPrompt, segment.title, segment.handoff, segment.readBytes, segment.fileMtime);
  }

  segmentOfFile(file: string): SegmentRow | null {
    const row = rowOf(this.#db.prepare("SELECT * FROM segments WHERE file = ?").get(file));
    return row ? segmentOf(row) : null;
  }

  segments(botId: string): SegmentRow[] {
    return rowsOf(this.#db.prepare("SELECT * FROM segments WHERE bot_id = ? ORDER BY started_at, id").all(botId)).map(segmentOf);
  }

  /** Adds messages not stored yet; a message read again is left as it was. */
  addMessages(messages: readonly MessageRow[]): void {
    if (messages.length === 0) return;
    const insert = this.#db.prepare("INSERT INTO messages (id, segment_id, bot_id, at, role, text) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING");
    this.#db.exec("BEGIN");
    try {
      messages.forEach((message) => insert.run(message.id, message.segmentId, message.botId, message.at, message.role, message.text));
      this.#db.exec("COMMIT");
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  /** The messages around one message in its conversation, `span` on each side, in order. */
  messagesAround(messageId: string, span: number): MessageRow[] {
    const center = rowOf(this.#db.prepare("SELECT seq, segment_id FROM messages WHERE id = ?").get(messageId));
    if (!center) return [];
    const seq = numberOf(center, "seq");
    const before = rowsOf(this.#db.prepare("SELECT * FROM messages WHERE segment_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?").all(text(center, "segment_id"), seq, span)).reverse();
    const rest = rowsOf(this.#db.prepare("SELECT * FROM messages WHERE segment_id = ? AND seq >= ? ORDER BY seq LIMIT ?").all(text(center, "segment_id"), seq, span + 1));
    return [...before, ...rest].map((row) => ({ id: text(row, "id"), segmentId: text(row, "segment_id"), botId: text(row, "bot_id"), at: numberOrNull(row, "at"), role: roleOf(row), text: text(row, "text") }));
  }

  createAsk(ask: { id: string; botId: string; segmentId: string; messageId: string; quote: string; sessionId: string; at: number }): void {
    this.#db
      .prepare("INSERT INTO asks (id, bot_id, segment_id, message_id, quote, session_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(ask.id, ask.botId, ask.segmentId, ask.messageId, ask.quote, ask.sessionId, ask.at, ask.at);
  }

  /** Adds a question to a thread and returns its place in it. */
  addAskTurn(askId: string, question: string, at: number): number {
    const last = rowOf(this.#db.prepare("SELECT MAX(seq) AS seq FROM ask_turns WHERE ask_id = ?").get(askId));
    const seq = (numberOrNull(last ?? {}, "seq") ?? -1) + 1;
    this.#db.prepare("INSERT INTO ask_turns (ask_id, seq, question, asked_at) VALUES (?, ?, ?, ?)").run(askId, seq, question, at);
    this.#db.prepare("UPDATE asks SET updated_at = ? WHERE id = ?").run(at, askId);
    return seq;
  }

  answerAskTurn(askId: string, seq: number, outcome: { answer: string | null; error: string | null }, at: number): void {
    this.#db.prepare("UPDATE ask_turns SET answer = ?, error = ?, answered_at = ? WHERE ask_id = ? AND seq = ?").run(outcome.answer, outcome.error, at, askId, seq);
    this.#db.prepare("UPDATE asks SET updated_at = ? WHERE id = ?").run(at, askId);
  }

  setAskConclusion(askId: string, conclusion: string, sentAt: number | null, at: number): void {
    this.#db.prepare("UPDATE asks SET conclusion = ?, sent_at = ?, updated_at = ? WHERE id = ?").run(conclusion, sentAt, at, askId);
  }

  ask(askId: string): StoredAsk | null {
    const row = rowOf(this.#db.prepare("SELECT * FROM asks WHERE id = ?").get(askId));
    return row ? this.#storedAsk(row) : null;
  }

  asks(botId: string): AskThread[] {
    return rowsOf(this.#db.prepare("SELECT * FROM asks WHERE bot_id = ? ORDER BY created_at, id").all(botId)).map((row) => this.#storedAsk(row).thread);
  }

  #storedAsk(row: Row): StoredAsk {
    const id = text(row, "id");
    const turns = rowsOf(this.#db.prepare("SELECT * FROM ask_turns WHERE ask_id = ? ORDER BY seq").all(id)).map(
      (turn): AskTurn => ({
        question: text(turn, "question"),
        answer: textOrNull(turn, "answer"),
        error: textOrNull(turn, "error"),
        askedAt: numberOf(turn, "asked_at"),
        answeredAt: numberOrNull(turn, "answered_at"),
      }),
    );
    return {
      botId: text(row, "bot_id"),
      sessionId: text(row, "session_id"),
      thread: {
        id,
        segmentId: text(row, "segment_id"),
        messageId: text(row, "message_id"),
        quote: text(row, "quote"),
        turns,
        conclusion: textOrNull(row, "conclusion"),
        sentAt: numberOrNull(row, "sent_at"),
        createdAt: numberOf(row, "created_at"),
        updatedAt: numberOf(row, "updated_at"),
      },
    };
  }

  saveWorker(worker: BotWorker): void {
    this.#db
      .prepare("INSERT INTO bot_workers (session_id, bot_id, label, card_id, cwd, prompt, started_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (session_id) DO NOTHING")
      .run(worker.sessionId, worker.botId, worker.label, worker.cardId, worker.cwd, worker.prompt, worker.startedAt);
  }

  workers(botId: string): BotWorker[] {
    return rowsOf(this.#db.prepare("SELECT * FROM bot_workers WHERE bot_id = ? ORDER BY started_at").all(botId)).map((row) => ({
      sessionId: text(row, "session_id"),
      botId: text(row, "bot_id"),
      label: text(row, "label"),
      cardId: textOrNull(row, "card_id"),
      cwd: text(row, "cwd"),
      prompt: text(row, "prompt"),
      startedAt: numberOf(row, "started_at"),
    }));
  }

  /**
   * Messages holding every word of `query`, newest first. Words of three characters or more go through the
   * trigram index, so a Korean word is found inside a longer one; with any shorter word the text is scanned.
   */
  search(botId: string, query: string): ThreadSearchHit[] {
    const terms = query.replace(/"/g, " ").split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [];
    const found = terms.every((term) => term.length >= TRIGRAM)
      ? this.#db
          .prepare(
            `SELECT m.* FROM messages_fts f JOIN messages m ON m.seq = f.rowid
             WHERE messages_fts MATCH ? AND m.bot_id = ? AND m.role != 'notice' ORDER BY m.at DESC, m.seq DESC LIMIT ?`,
          )
          .all(terms.map((term) => `"${term}"`).join(" "), botId, SEARCH_LIMIT)
      : this.#db
          .prepare(`SELECT * FROM messages WHERE bot_id = ? AND role != 'notice' AND ${terms.map(() => "text LIKE ? ESCAPE '\\'").join(" AND ")} ORDER BY at DESC, seq DESC LIMIT ?`)
          .all(botId, ...terms.map(likeEscape), SEARCH_LIMIT);
    return rowsOf(found).map((row) => ({
      messageId: text(row, "id"),
      segmentId: text(row, "segment_id"),
      at: numberOrNull(row, "at"),
      role: roleOf(row),
      snippet: snippetOf(text(row, "text"), terms),
    }));
  }
}
