import {
    parse,
} from "pgsql-parser";
import {
    TABLES,
    TABLES_METADATA,
    type SQLTable,
} from "./config.ts";
import {
    get_logger,
} from "../logger.js";

export async function validateTableCreateSql() {
    const logger = get_logger();

    const tasks = TABLES
        .map(table => ({ table, CREATE: TABLES_METADATA[table]?.CREATE }))
        .filter((t): t is { table: SQLTable; CREATE: string } => !!t.CREATE)
        .map(async ({ table, CREATE }) => {
            try {
                await parse(CREATE);
                return null;
            } catch (err) {
                const error_msg = err instanceof Error ? err.message : String(err);
                return `{${table}} SQL 驗證失敗：\n${error_msg}`;
            };
        });

    const results = await Promise.all(tasks);
    const errors = results.filter((r) => r !== null);

    if (errors.length === 0) return;

    for (const msg of errors) {
        logger.error(msg);
    };

    process.exit(1);
};
