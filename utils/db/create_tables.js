import {
    connectPool,
} from "./db.ts";
import {
    get_logger,
    isLoggerDebug,
} from "../logger.js";
import {
    updateProgress,
} from "../progress.ts";
import {
    importModules,
} from "../customs/custom_import.js";

/**
 * @param {boolean} [cache]
 * @returns {Promise<Set<import("./config").SQLTable>>}
 */
export async function create_tables(cache = true) {
    const logger = get_logger();
    /** @type {Set<import("./config").SQLTable>} */
    const created = new Set();

    const { TABLES_METADATA } =
        /** @type {import("./config")} */
        (await importModules("./config.ts", cache));

    const commands = Object.entries(TABLES_METADATA)
        .filter(([_, value]) => value.CREATE !== undefined)
        .map(([key, value]) => /** @type {[keyof typeof TABLES_METADATA, string]} */([key, (value.CREATE)]));

    const client = await connectPool();
    try {
        const table_names = commands.map(([table_name]) => table_name);
        const { rows } = await client.query(
            `
            SELECT name, to_regclass(name) IS NOT NULL AS table_exists
            FROM unnest($1::text[]) AS name
            `,
            [table_names],
        );
        const existsByTable = new Map(
            rows.map((row) => [/** @type {string} */ (row.name), Boolean(row.table_exists)]),
        );

        for (const [table_name, command] of commands) {
            if (existsByTable.get(table_name)) continue;

            if (isLoggerDebug()) {
                logger.info(`創建資料庫表: ${table_name}`);
            } else {
                updateProgress(`正在建立資料庫表: ${table_name}`);
            };

            await client.query(command);
            created.add(table_name);
        };
    } finally {
        client.release();
    };

    return created;
};
