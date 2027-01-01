import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import neo4j, { type Driver } from "neo4j-driver";

export type HydraDbTransport = "auto" | "bolt" | "http";

export interface HydraDbConfig {
  boltUrl: string;
  httpUrl: string;
  adminUrl: string;
  graphNamespace: string;
  graphId: string;
  cellId: string;
  authToken: string;
  allowPlaintext: boolean;
  transport: HydraDbTransport;
  requestTimeoutMs: number;
}

export interface HydraDbConfigOverrides {
  boltUrl?: string;
  httpUrl?: string;
  adminUrl?: string;
  graphNamespace?: string;
  graphId?: string;
  cellId?: string;
  authToken?: string;
  authTokenFile?: string;
  allowPlaintext?: boolean;
  transport?: HydraDbTransport;
  requestTimeoutMs?: number;
  env?: NodeJS.ProcessEnv;
}

export type CypherParams = Record<string, unknown>;
export type QueryResultRow = Record<string, unknown>;

export interface QueryResult {
  columns: string[];
  rows: QueryResultRow[];
  transport: "bolt" | "http";
}

export interface EndpointHealthResult {
  ok: boolean;
  statusCode?: number;
  body?: unknown;
  error?: string;
}

export interface HydraDbHealthStatus {
  healthy: boolean;
  httpHealthz: EndpointHealthResult;
  adminReadyz: EndpointHealthResult;
  bolt?: { ok: boolean; error?: string };
}

export interface HydraDbExecutor {
  query(cypher: string, params?: CypherParams): Promise<QueryResult>;
  checkHealth(): Promise<HydraDbHealthStatus>;
  close(): Promise<void>;
}

export class HydraDbConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HydraDbConfigError";
  }
}

export class HydraDbQueryError extends Error {
  constructor(
    message: string,
    public readonly details: {
      transport: "bolt" | "http";
      cypher: string;
      statusCode?: number;
    },
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "HydraDbQueryError";
  }
}

export const DEFAULT_HYDRADB_BOLT_URL = "bolt://127.0.0.1:7687";
export const DEFAULT_HYDRADB_HTTP_URL = "http://127.0.0.1:8443";
export const DEFAULT_HYDRADB_ADMIN_URL = "http://127.0.0.1:9090";
export const DEFAULT_HYDRADB_GRAPH_NAMESPACE = "default";
export const DEFAULT_HYDRADB_GRAPH_ID = "default";
export const DEFAULT_HYDRADB_CELL_ID = "cell-0";
export const DEFAULT_HYDRADB_AUTH_TOKEN_FILE = ".hydradb/auth-token";
export const DEFAULT_HYDRADB_TIMEOUT_MS = 30_000;

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

function parseBooleanEnv(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === "") return fallback;
  const normalized = value.trim().toLowerCase();
  if (normalized === "true" || normalized === "1" || normalized === "yes") return true;
  if (normalized === "false" || normalized === "0" || normalized === "no") return false;
  return fallback;
}

function parseTransport(value: string | undefined): HydraDbTransport {
  if (!value) return "auto";
  const normalized = value.trim().toLowerCase();
  if (normalized === "bolt" || normalized === "http" || normalized === "auto") {
    return normalized;
  }
  throw new HydraDbConfigError(
    `Invalid HYDRADB_TRANSPORT "${value}": expected "auto", "bolt", or "http".`,
  );
}

function readTokenFromFile(tokenFilePath: string): string | undefined {
  const candidates = path.isAbsolute(tokenFilePath)
    ? [tokenFilePath]
    : [path.resolve(process.cwd(), tokenFilePath), path.resolve(REPO_ROOT, tokenFilePath)];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      const content = readFileSync(candidate, "utf8").trim();
      if (content.length > 0) return content;
    }
  }
  return undefined;
}

export function resolveHydraDbAuthToken(overrides: HydraDbConfigOverrides = {}): string {
  const env = overrides.env ?? process.env;
  const direct = overrides.authToken?.trim() || env.HYDRADB_AUTH_TOKEN?.trim();
  if (direct) return direct;

  const tokenFile =
    overrides.authTokenFile?.trim() ||
    env.HYDRADB_AUTH_TOKEN_FILE?.trim() ||
    DEFAULT_HYDRADB_AUTH_TOKEN_FILE;
  const fromFile = readTokenFromFile(tokenFile);
  if (fromFile) return fromFile;

  throw new HydraDbConfigError(
    `HydraDB auth token not found. Set HYDRADB_AUTH_TOKEN or initialize "${tokenFile}" using ./infra/scripts/init-hydradb-token.ps1 (Windows) or ./infra/scripts/init-hydradb-token.sh (Linux/macOS).`,
  );
}

export function resolveHydraDbConfig(overrides: HydraDbConfigOverrides = {}): HydraDbConfig {
  const env = overrides.env ?? process.env;
  const authToken = resolveHydraDbAuthToken(overrides);

  const rawTimeout = env.HYDRADB_REQUEST_TIMEOUT_MS?.trim();
  const parsedTimeout = rawTimeout ? Number(rawTimeout) : DEFAULT_HYDRADB_TIMEOUT_MS;
  const requestTimeoutMs =
    overrides.requestTimeoutMs ??
    (Number.isFinite(parsedTimeout) && parsedTimeout > 0
      ? parsedTimeout
      : DEFAULT_HYDRADB_TIMEOUT_MS);

  return {
    boltUrl: (overrides.boltUrl ?? env.HYDRADB_BOLT_URL ?? DEFAULT_HYDRADB_BOLT_URL).trim(),
    httpUrl: (overrides.httpUrl ?? env.HYDRADB_HTTP_URL ?? DEFAULT_HYDRADB_HTTP_URL)
      .trim()
      .replace(/\/+$/, ""),
    adminUrl: (overrides.adminUrl ?? env.HYDRADB_ADMIN_URL ?? DEFAULT_HYDRADB_ADMIN_URL)
      .trim()
      .replace(/\/+$/, ""),
    graphNamespace: (
      overrides.graphNamespace ??
      env.HYDRADB_GRAPH_NAMESPACE ??
      DEFAULT_HYDRADB_GRAPH_NAMESPACE
    ).trim(),
    graphId: (overrides.graphId ?? env.HYDRADB_GRAPH_ID ?? DEFAULT_HYDRADB_GRAPH_ID).trim(),
    cellId: (overrides.cellId ?? env.HYDRADB_CELL_ID ?? DEFAULT_HYDRADB_CELL_ID).trim(),
    authToken,
    allowPlaintext: overrides.allowPlaintext ?? parseBooleanEnv(env.HYDRADB_ALLOW_PLAINTEXT, true),
    transport: overrides.transport ?? parseTransport(env.HYDRADB_TRANSPORT),
    requestTimeoutMs,
  };
}

/**
 * Converts JS parameter values into Bolt-typed values.
 *
 * JavaScript numbers serialize as 64-bit floats in neo4j-driver unless wrapped with `neo4j.int`.
 * HydraDB requires signed 64-bit integers for node `id` keys and integer properties.
 */
export function toBoltValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return neo4j.int(value);
  if (typeof value === "number") {
    return Number.isSafeInteger(value) ? neo4j.int(value) : value;
  }
  if (Array.isArray(value)) return value.map((item) => toBoltValue(item));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry !== undefined) {
        out[key] = toBoltValue(entry);
      }
    }
    return out;
  }
  return value;
}

export function fromBoltValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (neo4j.isInt(value)) {
    return value.inSafeRange() ? value.toNumber() : value.toBigInt();
  }
  if (Array.isArray(value)) return value.map((item) => fromBoltValue(item));
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if ("properties" in record && typeof record.properties === "object" && record.properties) {
      const converted: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(record)) {
        converted[key] = fromBoltValue(entry);
      }
      return converted;
    }
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(record)) {
      out[key] = fromBoltValue(entry);
    }
    return out;
  }
  return value;
}

function isBoltTransportFailure(error: unknown): boolean {
  const candidates: unknown[] = [error];
  if (error instanceof HydraDbQueryError && error.cause !== undefined) {
    candidates.push(error.cause);
  }
  for (const candidate of candidates) {
    if (!(candidate instanceof Error)) continue;
    const code = (candidate as { code?: unknown }).code;
    if (typeof code === "string") {
      if (
        code.startsWith("ServiceUnavailable") ||
        code.startsWith("SessionExpired") ||
        code.startsWith("Neo.TransientError") ||
        code === "ERR_OUT_OF_RANGE" ||
        code === "ECONNREFUSED" ||
        code === "ETIMEDOUT" ||
        code === "EHOSTUNREACH" ||
        code === "ENOTFOUND"
      ) {
        return true;
      }
    }
    const msg = candidate.message.toLowerCase();
    if (
      msg.includes("econnrefused") ||
      msg.includes("socket") ||
      msg.includes("failed to connect") ||
      msg.includes("could not perform discovery") ||
      msg.includes("connection acquisition timed out") ||
      msg.includes("serviceunavailable")
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Unwraps HydraDB HTTP Query API typed value envelopes (`{ type: "integer", value: 1 }`,
 * `{ type: "null" }`, `{ type: "list", value: [...] }`, `{ type: "map", value: {...} }`) into
 * plain JavaScript values while leaving already-plain scalars untouched.
 */
export function unwrapHttpCellValue(cell: unknown): unknown {
  if (cell === null || cell === undefined || typeof cell !== "object") {
    return cell;
  }
  if (Array.isArray(cell)) {
    return cell.map((item) => unwrapHttpCellValue(item));
  }
  const obj = cell as Record<string, unknown>;
  if (typeof obj.type === "string") {
    switch (obj.type) {
      case "null":
        return null;
      case "integer":
      case "vertex_id":
      case "edge_id":
      case "float":
      case "string":
      case "boolean":
        return obj.value;
      case "list":
        return Array.isArray(obj.value) ? obj.value.map((item) => unwrapHttpCellValue(item)) : [];
      case "map":
        if (obj.value && typeof obj.value === "object" && !Array.isArray(obj.value)) {
          const out: Record<string, unknown> = {};
          for (const [key, val] of Object.entries(obj.value as Record<string, unknown>)) {
            out[key] = unwrapHttpCellValue(val);
          }
          return out;
        }
        return {};
      default:
        if ("value" in obj) return unwrapHttpCellValue(obj.value);
    }
  }
  return cell;
}

/**
 * Normalizes the JSON shapes returned by HydraDB's HTTP Query API into uniform rows.
 */
export function parseHttpQueryResponse(payload: unknown): {
  columns: string[];
  rows: QueryResultRow[];
} {
  if (payload === null || payload === undefined || typeof payload !== "object") {
    return { columns: [], rows: [] };
  }
  const data = payload as Record<string, unknown>;

  if (Array.isArray(data.columns) && Array.isArray(data.rows)) {
    const columns = data.columns.map(String);
    const rows = data.rows.map((rawRow) => {
      if (Array.isArray(rawRow)) {
        const row: QueryResultRow = {};
        for (let i = 0; i < columns.length; i += 1) {
          const col = columns[i];
          if (col !== undefined) row[col] = unwrapHttpCellValue(rawRow[i]);
        }
        return row;
      }
      if (rawRow && typeof rawRow === "object") {
        const out: QueryResultRow = {};
        for (const [key, val] of Object.entries(rawRow as QueryResultRow)) {
          out[key] = unwrapHttpCellValue(val);
        }
        return out;
      }
      return {};
    });
    return { columns, rows };
  }

  if (Array.isArray(data.records)) {
    const rows = data.records
      .filter((entry): entry is QueryResultRow => entry !== null && typeof entry === "object")
      .map((record) => {
        const out: QueryResultRow = {};
        for (const [key, val] of Object.entries(record)) {
          out[key] = unwrapHttpCellValue(val);
        }
        return out;
      });
    const first = rows[0];
    const columns = first ? Object.keys(first) : [];
    return { columns, rows };
  }

  if (Array.isArray(data.results)) {
    const firstResult = data.results[0] as Record<string, unknown> | undefined;
    if (firstResult && Array.isArray(firstResult.columns) && Array.isArray(firstResult.data)) {
      const columns = firstResult.columns.map(String);
      const rows = (firstResult.data as Array<{ row?: unknown[] }>).map((entry) => {
        const values = Array.isArray(entry.row) ? entry.row : [];
        const row: QueryResultRow = {};
        for (let i = 0; i < columns.length; i += 1) {
          const col = columns[i];
          if (col !== undefined) row[col] = unwrapHttpCellValue(values[i]);
        }
        return row;
      });
      return { columns, rows };
    }
  }

  return { columns: [], rows: [] };
}

export class HydraDbClient implements HydraDbExecutor {
  private driver: Driver | null = null;
  private readonly fetchImpl: typeof fetch;

  constructor(
    public readonly config: HydraDbConfig,
    options: { fetch?: typeof fetch; driver?: Driver } = {},
  ) {
    this.fetchImpl = options.fetch ?? fetch;
    if (options.driver) {
      this.driver = options.driver;
    }
  }

  private getDriver(): Driver {
    if (!this.driver) {
      this.driver = neo4j.driver(
        this.config.boltUrl,
        neo4j.auth.basic("hydradb", this.config.authToken),
        {
          encrypted: this.config.allowPlaintext ? "ENCRYPTION_OFF" : "ENCRYPTION_ON",
          connectionTimeout: this.config.requestTimeoutMs,
          connectionAcquisitionTimeout: this.config.requestTimeoutMs,
        },
      );
    }
    return this.driver;
  }

  async query(cypher: string, params: CypherParams = {}): Promise<QueryResult> {
    if (this.config.transport === "http") {
      return this.queryViaHttp(cypher, params);
    }
    if (this.config.transport === "bolt") {
      return this.queryViaBolt(cypher, params);
    }

    try {
      return await this.queryViaBolt(cypher, params);
    } catch (error) {
      if (isBoltTransportFailure(error)) {
        return this.queryViaHttp(cypher, params);
      }
      throw error;
    }
  }

  async queryViaBolt(cypher: string, params: CypherParams = {}): Promise<QueryResult> {
    let lastError: unknown;
    // neo4j-driver's Bolt handshake v2 can transiently throw ERR_OUT_OF_RANGE if the server's
    // handshake packet is split across TCP chunks; retry once on a fresh driver before failing.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const driver = this.getDriver();
      const session = driver.session({ database: this.config.graphId });
      try {
        const boltParams = toBoltValue(params) as Record<string, unknown>;
        const result = await session.run(cypher, boltParams);
        const columns = result.records[0] ? result.records[0].keys.map(String) : [];
        const rows = result.records.map((record) => {
          const row: QueryResultRow = {};
          for (const key of record.keys) {
            row[String(key)] = fromBoltValue(record.get(key));
          }
          return row;
        });
        return { columns, rows, transport: "bolt" };
      } catch (error) {
        lastError = error;
        const code = error instanceof Error ? (error as { code?: unknown }).code : undefined;
        if (attempt === 0 && code === "ERR_OUT_OF_RANGE") {
          await session.close().catch(() => {});
          await this.close().catch(() => {});
          continue;
        }
        if (error instanceof HydraDbQueryError) throw error;
        const message = error instanceof Error ? error.message : String(error);
        throw new HydraDbQueryError(
          `HydraDB Bolt query failed: ${message}`,
          { transport: "bolt", cypher },
          { cause: error },
        );
      } finally {
        await session.close().catch(() => {});
      }
    }

    const message = lastError instanceof Error ? lastError.message : String(lastError);
    throw new HydraDbQueryError(
      `HydraDB Bolt query failed: ${message}`,
      { transport: "bolt", cypher },
      { cause: lastError },
    );
  }

  async queryViaHttp(cypher: string, params: CypherParams = {}): Promise<QueryResult> {
    const url = `${this.config.httpUrl}/v1/graphs/${encodeURIComponent(this.config.graphId)}/query`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.requestTimeoutMs);

    try {
      const bodyPayload: Record<string, unknown> = {
        cell_id: this.config.cellId,
        query: cypher,
      };
      if (Object.keys(params).length > 0) {
        bodyPayload.parameters = params;
      }

      const response = await this.fetchImpl(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.authToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(bodyPayload),
        signal: controller.signal,
      });

      const rawText = await response.text();
      if (!response.ok) {
        throw new HydraDbQueryError(
          `HydraDB HTTP query failed with status ${response.status}: ${rawText || response.statusText}`,
          { transport: "http", cypher, statusCode: response.status },
        );
      }

      if (rawText.trim() === "") {
        return { columns: [], rows: [], transport: "http" };
      }

      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      if (parsed.error) {
        throw new HydraDbQueryError(
          `HydraDB HTTP query returned error: ${typeof parsed.error === "string" ? parsed.error : JSON.stringify(parsed.error)}`,
          { transport: "http", cypher, statusCode: response.status },
        );
      }

      const { columns, rows } = parseHttpQueryResponse(parsed);
      return { columns, rows, transport: "http" };
    } catch (error) {
      if (error instanceof HydraDbQueryError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new HydraDbQueryError(
        `HydraDB HTTP query failed: ${message}`,
        { transport: "http", cypher },
        { cause: error },
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  async checkHealth(): Promise<HydraDbHealthStatus> {
    const [httpHealthz, adminReadyz] = await Promise.all([
      this.checkHttpHealthz(),
      this.checkAdminReadyz(),
    ]);

    const status: HydraDbHealthStatus = {
      healthy: httpHealthz.ok && adminReadyz.ok,
      httpHealthz,
      adminReadyz,
    };

    if (this.config.transport !== "http") {
      try {
        await this.queryViaBolt("RETURN 1 AS ok");
        status.bolt = { ok: true };
      } catch (error) {
        status.bolt = {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }

    return status;
  }

  private async checkHttpHealthz(): Promise<EndpointHealthResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.requestTimeoutMs);
    try {
      const response = await this.fetchImpl(`${this.config.httpUrl}/healthz`, {
        method: "GET",
        signal: controller.signal,
      });
      const text = await response.text();
      let body: unknown = text;
      try {
        body = text.trim() ? JSON.parse(text) : undefined;
      } catch {
        // Keep raw text when response body is not JSON.
      }
      const isOkBody =
        typeof body === "object" &&
        body !== null &&
        (body as Record<string, unknown>).status === "ok";
      return {
        ok: response.ok && isOkBody,
        statusCode: response.status,
        body,
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  /**
   * HydraDB Admin `/readyz` returns HTTP 200 with an empty body (NOT JSON).
   */
  private async checkAdminReadyz(): Promise<EndpointHealthResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.requestTimeoutMs);
    try {
      const response = await this.fetchImpl(`${this.config.adminUrl}/readyz`, {
        method: "GET",
        signal: controller.signal,
      });
      return {
        ok: response.status === 200,
        statusCode: response.status,
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  async close(): Promise<void> {
    if (this.driver) {
      const active = this.driver;
      this.driver = null;
      await active.close();
    }
  }
}

export function createHydraDbClient(overrides: HydraDbConfigOverrides = {}): HydraDbClient {
  return new HydraDbClient(resolveHydraDbConfig(overrides));
}
