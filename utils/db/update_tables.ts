import {
    parse,
    deparse,
} from "pgsql-parser";

import {
    connectPool,
    type PoolClient,
} from "./db.ts";
import {
    get_logger,
    isLoggerDebug,
} from "../logger.js";
import {
    clearProgress,
    updateProgress,
} from "../progress.ts";
import {
    importModules,
} from "../customs/custom_import.js";
import {
    type SQLTable,
    type TableMeta,
} from "./config.ts";

/* ------------------------------------------------------------------ */
/* 型別輔助                                                            */
/* ------------------------------------------------------------------ */

/** pgsql-parser 產出的 AST 節點（動態、巢狀的物件結構） */
type AstNode = Record<string, unknown>;

/** parse() 回傳值中 stmts 陣列的元素 */
type RawStmt = AstNode;

/** deparse 的輸入型別（沿用套件定義） */
type DeparseInput = Parameters<typeof deparse>[0];

/* ---------- 型別守衛與取值輔助 ---------- */

function isRecord(value: unknown): value is AstNode {
    return typeof value === "object" && value !== null && !Array.isArray(value);
};

function asAstNode(value: unknown): AstNode | undefined {
    return isRecord(value) ? value : undefined;
};

function asAstArray(value: unknown): AstNode[] {
    if (!Array.isArray(value)) return [];
    return value.filter(isRecord);
};

function asString(value: unknown): string | undefined {
    return typeof value === "string" ? value : undefined;
};

function asNumber(value: unknown): number | undefined {
    return typeof value === "number" ? value : undefined;
};

/** 取得 RangeVar.relname（AST 中的 relation 節點） */
function getRelationRelname(node: AstNode): string | undefined {
    const relation = asAstNode(node.relation);
    return relation ? asString(relation.relname) : undefined;
};

/* ------------------------------------------------------------------ */
/* SQL 字串編碼與 multi-statement 結果處理                             */
/* ------------------------------------------------------------------ */

function quoteIdent(name: string): string {
    return `"${name.replaceAll("\"", "\"\"")}"`;
};

function quoteLiteral(value: string): string {
    return `'${value.replaceAll("'", "''")}'`;
};

function sqlTextArray(values: string[]): string {
    return `ARRAY[${values.map(quoteLiteral).join(", ")}]::text[]`;
};

type StatementResult = {
    command: string;
    rows: AstNode[];
};

async function runQueryStatements(
    client: PoolClient,
    sql: string,
): Promise<StatementResult[]> {
    const raw: unknown = await client.query(sql);
    const results: unknown[] = Array.isArray(raw) ? raw : [raw];

    return results.map((value) => {
        const result = asAstNode(value) ?? {};
        const rows = Array.isArray(result.rows) ? result.rows.filter(isRecord) : [];
        return {
            command: asString(result.command) ?? "",
            rows,
        };
    });
};

function formatErrorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
};

type ReadStatement = {
    label: string;
    sql: string;
};

/**
 * 先以單次請求批次讀取；若批次失敗，改為逐項執行。
 * 逐項模式下單一語句失敗只會讓該項結果為 undefined，不影響其他讀取結果。
 */
async function runReadStatements(
    client: PoolClient,
    statements: ReadStatement[],
    logger: ReturnType<typeof get_logger>,
): Promise<(StatementResult | undefined)[]> {
    try {
        const results = await runQueryStatements(
            client,
            statements.map((statement) => statement.sql).join(";\n") + ";",
        );
        if (results.length === statements.length) return results;
        logger.warn(
            `批次讀取資料庫結構回傳數量不符（預期 ${statements.length}，實際 ${results.length}），改為逐項讀取`,
        );
    } catch (err) {
        logger.warn(`批次讀取資料庫結構失敗，改為逐項讀取: ${formatErrorMessage(err)}`);
    };

    const results: (StatementResult | undefined)[] = [];
    for (const statement of statements) {
        try {
            const [result] = await runQueryStatements(client, statement.sql);
            results.push(result);
        } catch (err) {
            logger.error(`讀取${statement.label}失敗: ${formatErrorMessage(err)}`);
            results.push(undefined);
        };
    };
    return results;
};

/* ------------------------------------------------------------------ */
/* deparse 工具                                                        */
/* ------------------------------------------------------------------ */

async function runDeparse(ast: AstNode): Promise<string> {
    const out: unknown = await deparse(ast as unknown as DeparseInput);
    if (typeof out === "string") return out;
    if (isRecord(out) && typeof out.query === "string") return out.query;
    return String(out ?? "");
};

/** 把單一 AST 節點序列化回 SQL（例如 CREATE INDEX） */
async function deparseStmt(node: AstNode, version: number): Promise<string> {
    return runDeparse({
        version,
        stmts: [{ stmt: node }],
    });
};

/** 把一組 tableElts 包成最小可用的 CREATE TABLE 後反序列化 */
async function renderMinimalCreateStmt(
    tableElts: AstNode[],
    version: number,
): Promise<string> {
    return deparseStmt(
        {
            CreateStmt: {
                relation: { relname: "__render__" },
                tableElts,
                inhRelations: [],
                constraints: [],
                options: [],
                oncommit: "ONCOMMIT_NOOP",
                if_not_exists: false,
            },
        },
        version,
    );
};

/* ------------------------------------------------------------------ */
/* SQL 文字處理小工具                                                  */
/* ------------------------------------------------------------------ */

/** 取得 CREATE TABLE (...) 最外層括號內的內容 */
function extractCreateTableBody(sql: string): string {
    const open = sql.indexOf("(");
    if (open < 0) return "";

    let depth = 0;
    let inSingle = false;
    let inDouble = false;

    for (let i = open; i < sql.length; i++) {
        const ch = sql[i];

        if (inSingle) {
            if (ch === "'") {
                if (sql[i + 1] === "'") { i++; continue; }
                inSingle = false;
            }
            continue;
        };

        if (inDouble) {
            if (ch === '"') {
                if (sql[i + 1] === '"') { i++; continue; }
                inDouble = false;
            }
            continue;
        };

        if (ch === "'") { inSingle = true; continue; }
        if (ch === '"') { inDouble = true; continue; }

        if (ch === "(") {
            depth++;
        } else if (ch === ")") {
            depth--;
            if (depth === 0) {
                return sql.slice(open + 1, i);
            };
        };
    };

    return "";
};

/** 依「最外層逗號」切分，忽略字串與括號內的逗號 */
function splitTopLevel(body: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let start = 0;
    let inSingle = false;
    let inDouble = false;

    for (let i = 0; i < body.length; i++) {
        const ch = body[i];

        if (inSingle) {
            if (ch === "'") {
                if (body[i + 1] === "'") { i++; continue; }
                inSingle = false;
            };
            continue;
        };

        if (inDouble) {
            if (ch === '"') {
                if (body[i + 1] === '"') { i++; continue; }
                inDouble = false;
            };
            continue;
        };

        if (ch === "'") { inSingle = true; continue; }
        if (ch === '"') { inDouble = true; continue; }
        if (ch === "(") { depth++; continue; }
        if (ch === ")") { depth--; continue; }

        if (ch === "," && depth === 0) {
            parts.push(body.slice(start, i));
            start = i + 1;
        };
    };

    parts.push(body.slice(start));
    return parts.map((p) => p.trim()).filter(Boolean);
};

/* ------------------------------------------------------------------ */
/* 單一元素 → SQL 片段                                                 */
/* ------------------------------------------------------------------ */

async function renderColumn(colEl: AstNode, version: number): Promise<string> {
    const sql = await renderMinimalCreateStmt([colEl], version);
    return extractCreateTableBody(sql).trim();
};

/** 用來當 ALTER TABLE ADD 時的佔位欄位，避免只有約束的 CREATE TABLE 被拒 */
const DUMMY_COLUMN: AstNode = {
    ColumnDef: {
        colname: "__dummy__",
        typeName: {
            names: [
                { String: { str: "pg_catalog" } },
                { String: { str: "int4" } },
            ],
            typemod: -1,
            location: -1,
        },
        is_local: true,
        constraints: [],
        location: -1,
    },
};

async function renderConstraint(constraintEl: AstNode, version: number): Promise<string> {
    const sql = await renderMinimalCreateStmt([DUMMY_COLUMN, constraintEl], version);
    const parts = splitTopLevel(extractCreateTableBody(sql));
    // parts[0] 是 dummy 欄位，之後才是約束本身
    return parts.slice(1).join(", ").trim();
};

/* ------------------------------------------------------------------ */
/* 約束比對：用暫存 schema 讓 PG 自己產生「期望的定義」                */
/* ------------------------------------------------------------------ */

/**
 * 為什麼要另開 schema？
 *
 *   `pg_get_constraintdef()` 回傳的是 PostgreSQL **正規化後**的定義
 *   （BETWEEN 會展開成 >= AND <=、字串會補 cast、括號層數也不同…），
 *   跟自己 deparse 的 AST 文字永遠長不一樣。
 *
 * 做法：
 *   1. 在 `__expected_check` 裡，用 TABLES_METADATA 的列定義建出同名表（只有欄位）
 *   2. 把 AST 裡的表級約束 `ALTER TABLE __expected_check.xxx ADD ...` 加上去
 *   3. `pg_get_constraintdef()` 讀回 PG 正規化後的定義字串
 *   4. 跟正式表的 `pg_get_constraintdef()` 直接字串比對
 *
 *   因為兩邊都經過 PG 解析器，輸出格式一定一致（FK 的 REFERENCES 前綴問題見下方註解）。
 */
const CHECK_SCHEMA = "__expected_check";

type ParsedTableInfo = {
    version: number;
    createBody: AstNode | undefined;
    indexBodies: AstNode[];
};

type ParsedTableResult =
    | { table_name: SQLTable; info: ParsedTableInfo }
    | { table_name: SQLTable; error: string };

async function parseTableCreateSql(
    table_name: SQLTable,
    createSql: string,
): Promise<ParsedTableResult> {
    let parsed: unknown;
    try {
        parsed = await parse(createSql);
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
            table_name,
            error: `表 ${table_name} 的 SQL 解析失敗: ${message}`,
        };
    };

    if (!isRecord(parsed)) {
        return {
            table_name,
            error: `表 ${table_name} 的 SQL 解析結果格式不正確`,
        };
    };

    const version: number = asNumber(parsed.version) ?? 0;
    const rawStmts: RawStmt[] = asAstArray(parsed.stmts);

    let createBody: AstNode | undefined;
    const indexBodies: AstNode[] = [];

    for (const raw of rawStmts) {
        const stmt = asAstNode(raw.stmt);
        if (!stmt) continue;

        const createBodyCandidate = asAstNode(stmt.CreateStmt);
        if (createBodyCandidate && getRelationRelname(createBodyCandidate) === table_name) {
            createBody = createBodyCandidate;
        };

        const indexBody = asAstNode(stmt.IndexStmt);
        if (indexBody && getRelationRelname(indexBody) === table_name) {
            indexBodies.push(indexBody);
        };
    };

    return {
        table_name,
        info: { version, createBody, indexBodies },
    };
};

type ExpectedCreateStatement = {
    table_name: SQLTable;
    sql: string;
};

type ExpectedAlterStatement = {
    table_name: SQLTable;
    constraint_name: string;
    sql: string;
};

type ExpectedSchemaPlan = {
    sql: string;
    selectSql: string;
    createStatements: ExpectedCreateStatement[];
    alterStatements: ExpectedAlterStatement[];
};

type SavepointResult =
    | { ok: true }
    | { ok: false; error: unknown };

async function runStatementInSavepoint(
    client: PoolClient,
    savepoint: string,
    sql: string,
): Promise<SavepointResult> {
    await client.query(`SAVEPOINT ${savepoint}`);
    try {
        await client.query(sql);
    } catch (error) {
        await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        await client.query(`RELEASE SAVEPOINT ${savepoint}`);
        return { ok: false, error };
    };
    await client.query(`RELEASE SAVEPOINT ${savepoint}`);
    return { ok: true };
};

/**
 * 批次建立暫存 schema 失敗時的逐項退路：
 * 以 savepoint 隔離每個 CREATE TABLE / ALTER TABLE，單項失敗只記錄並跳過。
 */
async function collectExpectedConstraintsIsolated(
    client: PoolClient,
    plan: ExpectedSchemaPlan,
    logger: ReturnType<typeof get_logger>,
): Promise<StatementResult | undefined> {
    try {
        await client.query(`DROP SCHEMA IF EXISTS ${CHECK_SCHEMA} CASCADE`);
    } catch (err) {
        logger.error(`清理暫存 schema ${CHECK_SCHEMA} 失敗: ${formatErrorMessage(err)}`);
        return undefined;
    };

    try {
        await client.query("BEGIN");
        await client.query(`CREATE SCHEMA ${CHECK_SCHEMA}`);
        await client.query(`SET LOCAL search_path TO ${CHECK_SCHEMA}, public`);
    } catch (err) {
        logger.error(`建立暫存 schema ${CHECK_SCHEMA} 失敗: ${formatErrorMessage(err)}`);
        try { await client.query("ROLLBACK"); } catch { /* ignore */ };
        return undefined;
    };

    try {
        for (const [index, statement] of plan.createStatements.entries()) {
            const result = await runStatementInSavepoint(
                client,
                `sp_expected_create_${index}`,
                statement.sql,
            );
            if (!result.ok) {
                logger.error(
                    `建立暫存表 ${statement.table_name} 失敗: ${formatErrorMessage(result.error)}`,
                );
            };
        };

        for (const [index, statement] of plan.alterStatements.entries()) {
            const result = await runStatementInSavepoint(
                client,
                `sp_expected_alter_${index}`,
                statement.sql,
            );
            if (!result.ok) {
                logger.error(
                    `建立暫存約束 ${statement.table_name}.${statement.constraint_name} 失敗: ${formatErrorMessage(result.error)}`,
                );
            };
        };

        const [selectResult] = await runQueryStatements(client, plan.selectSql);
        return selectResult;
    } catch (err) {
        logger.error(`建立約束比對資料失敗: ${formatErrorMessage(err)}`);
        return undefined;
    } finally {
        try {
            await client.query("ROLLBACK");
        } catch (err) {
            logger.error(`還原暫存 schema ${CHECK_SCHEMA} 失敗: ${formatErrorMessage(err)}`);
        };
    };
};

/* ------------------------------------------------------------------ */
/* 主流程                                                              */
/* ------------------------------------------------------------------ */

/**
 * 檢查每個表的目前狀態並自動執行 ALTER TABLE：
 *   - 補上缺少的欄位
 *   - 補上 / 更新定義有變的約束（CHECK / UNIQUE / PK / FK）
 *   - 補上缺少的索引
 */
export async function update_tables(ignore: Set<SQLTable> = new Set()): Promise<{ columnsAdded: number, constraintsAddedOrUpdated: number, indexesAdded: number }> {
    const logger = get_logger();
    const { TABLES_METADATA } = await importModules("./config.ts") as typeof import("./config");

    const stats = { columnsAdded: 0, constraintsAddedOrUpdated: 0, indexesAdded: 0 };

    const entries = Object.entries(TABLES_METADATA) as [SQLTable, TableMeta][];
    const client = await connectPool();

    try {
        /* ---------- 0. 每張表的 CREATE 只解析一次 ---------- */
        const parsedTables = new Map<SQLTable, ParsedTableInfo>();
        const parseResults = await Promise.all(
            entries
                .filter(([, meta]) => meta.CREATE !== undefined)
                .map(([table_name, meta]) => parseTableCreateSql(table_name, meta.CREATE!)),
        );
        for (const result of parseResults) {
            if ("error" in result) {
                clearProgress();
                logger.error(result.error);
            } else {
                parsedTables.set(result.table_name, result.info);
            };
        };

        const candidateTables: SQLTable[] = entries
            .filter(([table_name, meta]) => meta.CREATE !== undefined && !ignore.has(table_name))
            .map(([table_name]) => table_name);

        /* ---------- 1. 批次讀取：存在性／欄位／正式約束／索引 ---------- */
        const candidateIndexNames = new Set<string>();
        for (const table_name of candidateTables) {
            const info = parsedTables.get(table_name);
            if (!info?.createBody) continue;
            for (const indexBody of info.indexBodies) {
                const indexName = asString(indexBody.idxname);
                if (indexName) candidateIndexNames.add(indexName);
            };
        };

        const existingTables = new Set<string>();
        const columnsByTable = new Map<string, Set<string>>();
        const actualConstraintsByTable = new Map<string, Map<string, string>>();
        const existingIndexNames = new Set<string>();
        let existingTablesReadOk = true;
        let columnsReadOk = true;
        let constraintsReadOk = true;
        let indexesReadOk = true;

        if (candidateTables.length > 0) {
            const tableArray = sqlTextArray(candidateTables);
            const readStatements: ReadStatement[] = [
                {
                    label: "資料表存在狀態",
                    sql: `SELECT name, to_regclass(name) IS NOT NULL AS table_exists
                     FROM unnest(${tableArray}) AS name`,
                },
                {
                    label: "欄位",
                    sql: `SELECT table_name, column_name
                     FROM information_schema.columns
                     WHERE table_schema = current_schema()
                         AND table_name = ANY(${tableArray})`,
                },
                {
                    label: "約束",
                    sql: `SELECT c.relname AS table_name, con.conname, pg_get_constraintdef(con.oid) AS def
                     FROM pg_constraint con
                     JOIN pg_class c ON c.oid = con.conrelid
                     JOIN pg_namespace n ON n.oid = c.relnamespace
                     WHERE n.nspname = current_schema()
                         AND c.relname = ANY(${tableArray})`,
                },
                {
                    label: "索引",
                    sql: `SELECT indexname
                     FROM pg_indexes
                     WHERE schemaname = current_schema()
                         AND indexname = ANY(${sqlTextArray([...candidateIndexNames])})`,
                },
            ];

            const readResults = await runReadStatements(client, readStatements, logger);
            existingTablesReadOk = readResults[0] !== undefined;
            columnsReadOk = readResults[1] !== undefined;
            constraintsReadOk = readResults[2] !== undefined;
            indexesReadOk = readResults[3] !== undefined;

            for (const row of readResults[0]?.rows ?? []) {
                const name = asString(row.name);
                if (name && Boolean(row.table_exists)) existingTables.add(name);
            };

            for (const row of readResults[1]?.rows ?? []) {
                const table_name = asString(row.table_name);
                const column_name = asString(row.column_name);
                if (!table_name || !column_name) continue;
                let columns = columnsByTable.get(table_name);
                if (!columns) {
                    columns = new Set<string>();
                    columnsByTable.set(table_name, columns);
                };
                columns.add(column_name);
            };

            for (const row of readResults[2]?.rows ?? []) {
                const table_name = asString(row.table_name);
                const conname = asString(row.conname);
                const def = asString(row.def);
                if (!table_name || !conname || !def) continue;
                let constraints = actualConstraintsByTable.get(table_name);
                if (!constraints) {
                    constraints = new Map<string, string>();
                    actualConstraintsByTable.set(table_name, constraints);
                };
                constraints.set(conname, def);
            };

            for (const row of readResults[3]?.rows ?? []) {
                const indexName = asString(row.indexname);
                if (indexName) existingIndexNames.add(indexName);
            };

            // 個別讀取失敗時，只跳過依賴該資料的寫入階段，其餘結構更新照常進行。
            if (!existingTablesReadOk || !columnsReadOk || !constraintsReadOk || !indexesReadOk) {
                clearProgress();
            };
        };

        const processedTables: [SQLTable, ParsedTableInfo][] = [];
        for (const table_name of candidateTables) {
            const info = parsedTables.get(table_name);
            if (!info) continue; // parse 失敗已在上面記過 log
            if (!existingTables.has(table_name)) continue;
            if (!info.createBody) {
                clearProgress();
                logger.warn(`找不到表 ${table_name} 的 CREATE TABLE 定義`);
                continue;
            };
            processedTables.push([table_name, info]);
        };

        /* ---------- 2. 預算約束 body／暫存 schema 批次 SQL ---------- */
        const bodiesByTable = new Map<string, Map<string, string>>();
        const alterStatements: ExpectedAlterStatement[] = [];

        for (const [table_name, info] of processedTables) {
            const tableElts = asAstArray(info.createBody!.tableElts);
            const constraintElts = tableElts.filter((e) => !!e.Constraint);
            const bodies = new Map<string, string>();

            for (const conEl of constraintElts) {
                const constraint = asAstNode(conEl.Constraint);
                if (!constraint) continue;
                const name = asString(constraint.conname);
                if (!name) continue; // 無名約束跳過（由處理迴圈 warn）

                const body = await renderConstraint(conEl, info.version);
                bodies.set(name, body);

                // buildCheckSchema 已建好 PK / UNIQUE，這裡只補其餘約束
                const contype = asString(constraint.contype);
                if (contype !== "CONSTR_PRIMARY" && contype !== "CONSTR_UNIQUE") {
                    alterStatements.push({
                        table_name,
                        constraint_name: name,
                        sql: `ALTER TABLE ${CHECK_SCHEMA}.${quoteIdent(table_name)} ADD ${body}`,
                    });
                };
            };

            if (bodies.size > 0) bodiesByTable.set(table_name, bodies);
        };

        let expectedPlan: ExpectedSchemaPlan | undefined;
        if (bodiesByTable.size > 0) {
            const createStatements: ExpectedCreateStatement[] = [];
            for (const [table_name, meta] of entries) {
                if (meta.CREATE === undefined) continue;
                const info = parsedTables.get(table_name);
                if (!info?.createBody) continue;

                const tableElts = asAstArray(info.createBody.tableElts);
                const columnElts = tableElts.filter((e) => !!e.ColumnDef);
                const pkUniqueElts = tableElts.filter((e) => {
                    const constraint = asAstNode(e.Constraint);
                    if (!constraint) return false;
                    const contype = asString(constraint.contype);
                    return contype === "CONSTR_PRIMARY" || contype === "CONSTR_UNIQUE";
                });

                const eltSqls: string[] = await Promise.all(
                    columnElts.map((colEl) => renderColumn(colEl, info.version)),
                );
                for (const conEl of pkUniqueElts) {
                    eltSqls.push(await renderConstraint(conEl, info.version));
                };

                createStatements.push({
                    table_name,
                    sql: `CREATE TABLE ${CHECK_SCHEMA}.${quoteIdent(table_name)} (${eltSqls.join(", ")})`,
                });
            };

            const expectedTables = [...bodiesByTable.keys()];
            const selectSql = `SELECT c.relname AS table_name, con.conname, pg_get_constraintdef(con.oid) AS def
                FROM pg_constraint con
                JOIN pg_class c ON c.oid = con.conrelid
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = ${quoteLiteral(CHECK_SCHEMA)}
                    AND c.relname = ANY(${sqlTextArray(expectedTables)})`;

            expectedPlan = {
                sql: [
                    `DROP SCHEMA IF EXISTS ${CHECK_SCHEMA} CASCADE`,
                    "BEGIN",
                    `CREATE SCHEMA ${CHECK_SCHEMA}`,
                    `SET LOCAL search_path TO ${CHECK_SCHEMA}, public`,
                    ...createStatements.map((statement) => statement.sql),
                    ...alterStatements.map((statement) => statement.sql),
                    selectSql,
                    "ROLLBACK",
                ].join(";\n") + ";",
                selectSql,
                createStatements,
                alterStatements,
            };
        };

        /* ---------- 3. 逐項處理（罕見漂移寫入維持順序與逐項 log） ---------- */
        let expectedRan = false;
        const expectedDefsByTable = new Map<string, Map<string, string>>();
        const collectExpectedDefs = (selectResult: StatementResult | undefined) => {
            for (const row of selectResult?.rows ?? []) {
                const tableName = asString(row.table_name);
                const conname = asString(row.conname);
                const def = asString(row.def);
                if (!tableName || !conname || !def) continue;

                const bodies = bodiesByTable.get(tableName);
                if (!bodies?.has(conname)) continue;

                let expectedMap = expectedDefsByTable.get(tableName);
                if (!expectedMap) {
                    expectedMap = new Map<string, string>();
                    expectedDefsByTable.set(tableName, expectedMap);
                };
                expectedMap.set(conname, def);
            };
        };

        for (const [table_name, info] of processedTables) {
            const tableElts = asAstArray(info.createBody!.tableElts);
            const columnElts = tableElts.filter((e) => !!e.ColumnDef);
            const constraintElts = tableElts.filter((e) => !!e.Constraint);
            const version = info.version;

            /* ---------- 3.1 補上缺少的欄位 ---------- */
            if (columnsReadOk) {
                const existingColumns = columnsByTable.get(table_name) ?? new Set<string>();
                for (const colEl of columnElts) {
                    const columnDef = asAstNode(colEl.ColumnDef);
                    if (!columnDef) continue;
                    const colName = asString(columnDef.colname);
                    if (!colName) continue;
                    if (existingColumns.has(colName)) continue;

                    if (isLoggerDebug()) {
                        logger.info(`表 ${table_name} 補上欄位: ${colName}`);
                    } else {
                        updateProgress(`補欄位: ${table_name}.${colName}`);
                    };

                    try {
                        const colSql = await renderColumn(colEl, version);
                        await client.query(
                            `ALTER TABLE ${quoteIdent(table_name)} ADD COLUMN ${colSql}`,
                        );
                        stats.columnsAdded++;
                    } catch (err) {
                        clearProgress();
                        logger.error(
                            err instanceof Error
                                ? `表 ${table_name} 新增欄位 ${colName} 失敗: ${err.message}`
                                : String(err),
                        );
                    };
                };
            };

            /* ---------- 3.2 補上／更新約束 ---------- */
            // 首次進入約束處理時才執行暫存 schema（避免沒約束時白花往返）
            if (!expectedRan && constraintsReadOk && constraintElts.length > 0 && expectedPlan) {
                const plan = expectedPlan;
                expectedRan = true;
                try {
                    const expectedResults = await runQueryStatements(client, plan.sql);
                    const selectResult = expectedResults.find((r) => r.command === "SELECT");
                    collectExpectedDefs(selectResult);
                } catch (err) {
                    try { await client.query("ROLLBACK"); } catch { /* ignore */ };
                    logger.warn(
                        `批次建立約束比對資料失敗，改為逐項處理: ${formatErrorMessage(err)}`,
                    );

                    const selectResult = await collectExpectedConstraintsIsolated(client, plan, logger);
                    collectExpectedDefs(selectResult);
                };
            };

            // 3.2a. 先唸一下 AST 裡哪些約束沒有名字（PG 無法自動對應）
            for (const conEl of constraintElts) {
                const constraint = asAstNode(conEl.Constraint);
                if (constraint && !asString(constraint.conname)) {
                    clearProgress();
                    logger.warn(
                        `表 ${table_name} 有未命名的約束無法自動同步，請補上 CONSTRAINT 名稱`,
                    );
                };
            };

            if (expectedRan) {
                const expectedForTable = expectedDefsByTable.get(table_name);
                const existingMap = actualConstraintsByTable.get(table_name) ?? new Map<string, string>();
                const bodies = bodiesByTable.get(table_name) ?? new Map<string, string>();

                // 3.2b. 逐一比對，不一致就 DROP + ADD
                for (const [name, expectedDef] of expectedForTable ?? []) {
                    const actualDef = existingMap.get(name);
                    if (actualDef === expectedDef) continue; // 完全沒變

                    const body = bodies.get(name);
                    if (!body) continue;

                    const isUpdate = actualDef !== undefined;
                    if (isLoggerDebug()) {
                        logger.info(
                            isUpdate
                                ? `表 ${table_name} 更新約束: ${name}`
                                : `表 ${table_name} 補上約束: ${name}`,
                        );
                    } else {
                        updateProgress(`處理約束: ${table_name}.${name}`);
                    };

                    // DROP + ADD 必須同一個 transaction，避免「約束消失」的半殘狀態
                    await client.query("BEGIN");
                    try {
                        if (isUpdate) {
                            await client.query(
                                `ALTER TABLE ${quoteIdent(table_name)} DROP CONSTRAINT ${quoteIdent(name)}`,
                            );
                        };
                        await client.query(
                            `ALTER TABLE ${quoteIdent(table_name)} ADD ${body}`,
                        );
                        await client.query("COMMIT");
                        stats.constraintsAddedOrUpdated++;
                    } catch (err) {
                        await client.query("ROLLBACK");
                        clearProgress();
                        logger.error(
                            err instanceof Error
                                ? `表 ${table_name} 同步約束 ${name} 失敗: ${err.message}`
                                : String(err),
                        );
                    };
                };
            };

            /* ---------- 3.3 補上缺少的索引 ---------- */
            if (indexesReadOk) {
                for (const indexBody of info.indexBodies) {
                    const indexName = asString(indexBody.idxname);
                    if (!indexName) {
                        clearProgress();
                        logger.warn(`表 ${table_name} 有無法辨識名稱的索引`);
                        continue;
                    };
                    if (existingIndexNames.has(indexName)) continue;

                    if (isLoggerDebug()) {
                        logger.info(`表 ${table_name} 補上索引: ${indexName}`);
                    } else {
                        updateProgress(`補索引: ${table_name}.${indexName}`);
                    };

                    try {
                        const indexSql = await deparseStmt({ IndexStmt: indexBody }, version);
                        await client.query(indexSql);
                        stats.indexesAdded++;
                    } catch (err) {
                        clearProgress();
                        logger.error(
                            err instanceof Error
                                ? `表 ${table_name} 新增索引 ${indexName} 失敗: ${err.message}`
                                : String(err),
                        );
                    };
                };
            };
        };
    } finally {
        client.release();
    };

    return stats;
};
