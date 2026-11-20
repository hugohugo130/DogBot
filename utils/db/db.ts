import {
    Pool,
    Client as PGClient,
    type ClientConfig,
} from "pg";

import {
    importModules,
} from "../customs/custom_import.js";

type TableName = keyof typeof import("./config").TABLES_METADATA;

export class PoolClient extends PGClient {
    #began: boolean;
    table_name: string | null;

    constructor(config?: string | ClientConfig) {
        super(config);

        this.table_name = null;

        this.#began = false;
    };

    #check_table_name(): asserts this is { table_name: string } {
        if (!this.table_name) {
            throw new Error("Table name has not been set");
        };
    };

    async init(
        table_name: TableName,
        cache: boolean = false,
    ): Promise<void> {
        const { TABLES_METADATA } = (await importModules("./config.ts", cache)) as typeof import("./config");

        if (!(table_name in TABLES_METADATA)) {
            throw new Error("Table name must in the TABLES_METADATA");
        };

        this.table_name = table_name;
    };

    /**
     * @param {boolean} [force]
     * @returns {Promise<void>}
     */
    async begin(force: boolean = false): Promise<void> {
        if (!force && this.#began) return;

        await this.query("BEGIN");
        this.#began = true;
    };

    async commit() {
        await this.query("COMMIT");
        this.#began = false;
    };

    async rollback() {
        await this.query("ROLLBACK");
        this.#began = false;
    };

    /**
     * @param given_table_name - The table name to check, defaults to the name while initalizing
     * @returns Whether the table exists
     */
    async is_table_exists(given_table_name: string | null = null): Promise<boolean> {
        let table_name: string | null = given_table_name;
        if (!table_name) {
            this.#check_table_name();
            table_name = this.table_name;
        } else {
            const { TABLES_METADATA } = (await importModules("./config.ts", true)) as typeof import("./config");

            if (!(table_name in TABLES_METADATA)) {
                throw new Error("Table name must in the TABLES_METADATA");
            };
        };


        /*
        {
            command: 'SELECT',
            rowCount: 1,
            oid: null,
            rows: [ { table_exists: true } ], // <--- The result is here
            fields: [ { name: 'table_exists', dataTypeID: 16 } ] // 16 is the OID for boolean
        }
        */
        const command = `SELECT to_regclass('${table_name}') IS NOT NULL AS table_exists`;
        const result = await _pool.query(command);

        return !!result.rows[0]?.["table_exists"];
    };

    /**
     * @param {string[] | string} columns
     * @returns {Promise<unknown[]>}
     */
    async get(columns: string[] | string = "*"): Promise<unknown[]> {
        this.#check_table_name();

        if (!Array.isArray(columns)) {
            columns = [columns];
        };

        const command = `SELECT ${columns.join(", ")} FROM ${this.table_name}`;

        const result = await _pool.query(command);

        return result.rows;
    };

    async withTransaction<T>(fn: () => PromiseLike<T>): Promise<T> {
        try {
            await this.begin()
            const result = await fn();
            await this.commit()
            return result;
        } catch (err) {
            await this.rollback();
            throw err;
        } finally {
            this.release();
        };
    };

    // 避免 Typescript 不知道 PoolClient 其實有 release() method
    // Pool 會自動注入代碼
    // node_modules/pg-pool/index.js Line 342
    // client.release = this._releaseOnce(client, idleListener)
    declare release: (err?: Error | boolean) => void;
};

const connectionString = process.env.DATABASE_URL;

const _pool = new Pool({
    connectionString,
    Client: PoolClient,
}); // .env需填寫 DATABASE_URL

export async function connectPool(
    pool: Pool = _pool,
): Promise<PoolClient> {
    // @ts-expect-error - Pool 已經設定 Client 為 PoolClient
    return await pool.connect();
};

export function getConnectionStringDomainPort(): {
    host: string;
    port: number;
} {
    if (!connectionString) throw new Error("no connection string");
    const url = new URL(connectionString);

    return {
        host: url.hostname,
        port: parseInt(url.port) || 5432,
    };
};

export function getPool(): Pool {
    return _pool;
};
