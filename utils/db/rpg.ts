import {
    get_logger,
} from "../logger.js";
import {
    connectPool,
    getPool,
} from "./db.js";
import {
    RPGData,
    RPGInventory,
    RPGPartner,
    type FeedSettingType,
    type RPGPartnerSQLRow,
    type RPGUserPrivacySQLRow,
    type RPGFeedSettingsSQLRow,
} from "./tables.ts";
import {
    base_intimacy_xp,
    get_upgrade_xp_amount,
    intimacy_xp_boost_food,
    intimacy_xp_boost_lvl,
    random_intimacy_range,
    type TransactionsInfo,
} from "../config.ts";
import {
    TABLES,
} from "./config.ts";
import {
    food_data,
    RPGPrivacy,
    type FoodKey,
    type RPGCooldownKeys,
} from "../rpg.ts";
import {
    randint,
} from "../random.js";
import type {
    ValueOf,
} from "../types.d.ts";

// #region [rpg_users]

export async function load_rpg_data(userid: string): Promise<RPGData> {
    const table_name = "rpg_users" as const satisfies typeof TABLES[number];

    const command = `
        SELECT *
        FROM ${table_name}
        WHERE user_id = $1
        LIMIT 1
    `;

    const pool = getPool();
    const { rows } = await pool.query(
        command,
        [userid],
    ) as { rows: (Omit<import("./tables").RPGUsersSQLRow, "user_id">)[] };

    if (!rows.length) {
        const rpg_data = new RPGData(null, userid);
        save_rpg_data(userid, rpg_data).catch((reason) => {
            const logger = get_logger();
            logger.error(`新建 ${userid} 的 RPG Data 時出現錯誤：\n${reason}`);
        });
        return rpg_data;
    };

    const rpgUserData = rows[0];

    return new RPGData({
        ...rpgUserData,
        money: Number(rpgUserData.money), // 把返回的 BigInt 轉換成 Number
    }, userid);
};

export async function save_rpg_data(userid: string, rpg_data: RPGData): Promise<void> {
    const table_name = "rpg_users" as const satisfies typeof TABLES[number];

    const command = `
        INSERT INTO ${table_name} (
            user_id,
            money,
            hunger,
            daily,
            daily_times,
            daily_msg,
            job,
            fightjob,
            badge,
            married,
            married_with,
            married_at,
            third_party,
            third_party_with,
            third_party_at,
            autoeat
        )
        VALUES (
            $1::bigint,
            $2::bigint,
            $3::smallint,
            $4::timestamptz,
            $5::smallint,
            $6::boolean,
            $7::text,
            $8::text,
            $9::text,
            $10::boolean,
            $11::bigint,
            $12::timestamptz,
            $13::boolean,
            $14::bigint,
            $15::timestamptz,
            $16::boolean
        )
        ON CONFLICT (user_id)
        DO UPDATE SET
            money = EXCLUDED.money,
            hunger = EXCLUDED.hunger,
            daily = EXCLUDED.daily,
            daily_times = EXCLUDED.daily_times,
            daily_msg = EXCLUDED.daily_msg,
            job = EXCLUDED.job,
            fightjob = EXCLUDED.fightjob,
            badge = EXCLUDED.badge,
            married = EXCLUDED.married,
            married_with = EXCLUDED.married_with,
            married_at = EXCLUDED.married_at,
            third_party = EXCLUDED.third_party,
            third_party_with = EXCLUDED.third_party_with,
            third_party_at = EXCLUDED.third_party_at,
            autoeat = EXCLUDED.autoeat
    `;

    const {
        money,
        hunger,
        daily,
        daily_times,
        daily_msg,
        job,
        fightjob,
        badge,
        married,
        married_with,
        married_at,
        third_party,
        third_party_with,
        third_party_at,
        autoeat,
    } = rpg_data;

    const pool = getPool();
    await pool.query(
        command,
        [
            userid,
            money,
            hunger,
            daily,
            daily_times,
            daily_msg,
            job,
            fightjob,
            badge,
            married,
            married_with,
            married_at,
            third_party,
            third_party_with,
            third_party_at,
            autoeat,
        ],
    );
};

export async function has_third_party(userid: string): Promise<boolean> {
    const table_name = "rpg_users" as const satisfies typeof TABLES[number];

    const pool = getPool();
    const { rowCount } = await pool.query(`
        SELECT 1 FROM ${table_name}
        WHERE third_party = true
            AND third_party_with = $1
        LIMIT 1
    `, [userid],
    );

    return (rowCount ?? 0) > 0;
};

// #endregion [rpg_users]

// #region [inventory]

/**
 * 從 SQL 資料庫中 讀取 RPG 揹包資料
 */
export async function load_inventory(userid: string): Promise<RPGInventory> {
    const table_name = "inventory" as const satisfies typeof TABLES[number];

    const command = `
        SELECT item_id, amount
        FROM ${table_name}
        WHERE user_id = $1;
    `;

    const pool = getPool();
    const { rows } = await pool.query(
        command,
        [userid],
    ) as { rows: import("./tables").InventorySQLRow[] };

    const data = rows.reduce((acc, row) => {
        acc[row.item_id] = Number(row.amount); // 預設返回字符串
        return acc;
    }, {} as { [k: string]: number });

    return new RPGInventory(data, userid);
};

/**
 * 保存 RPG 揹包資料 到 SQL 資料庫
 */
export async function save_inventory(userid: string, inventory: RPGInventory): Promise<void> {
    const table_name = "inventory" as const satisfies typeof TABLES[number];

    const command = `
        WITH deleted AS (
            DELETE FROM ${table_name}
            WHERE user_id = $1::bigint
                AND item_id != ALL($2::text[])
        )
        INSERT INTO ${table_name} (user_id, item_id, amount)
        SELECT $1::bigint, item_id, amount
        FROM UNNEST($2::text[], $3::bigint[]) AS t(item_id, amount)
        ON CONFLICT (user_id, item_id)
            DO UPDATE SET amount = EXCLUDED.amount
    `;

    const entries = inventory
        .entries()
        .toArray()
        .filter(([, amount]) => amount > 0); // 不保存數量為 0 的物品

    // 拆分成兩個平行陣列
    const item_ids = entries.map(([item_id, _]) => item_id);
    const amounts = entries.map(([_, amount]) => amount);

    const pool = getPool();
    await pool.query(
        command,
        [userid, item_ids, amounts],
    );
};

// #endregion [inventory]

// #region [rpg_transactions]

/**
 * 從 SQL 資料庫中 讀取 RPG 交易資料
 */
export async function load_transactions(userid: string, amount: number = 10): Promise<TransactionsInfo[]> {
    const table_name = "rpg_transactions" as const satisfies typeof TABLES[number];

    const command = `
        SELECT created_at as "timestamp", original_user, target_user, type, amount
        FROM ${table_name}
        WHERE original_user = $1
            OR target_user = $1
            OR target_user = '<@' || $1 || '>'
            OR original_user = '<@' || $1 || '>'
        ORDER BY created_at DESC
        ${amount ? `LIMIT ${amount}` : ""}
    `;

    const pool = getPool();
    const { rows } = await pool.query(
        command,
        [userid],
    ) as { rows: import("./tables").RPGTransactionsSQLRow[] };

    return rows.map(row => ({
        ...row,
        timestamp: Math.floor(row.timestamp.getTime() / 1000),
        amount: Number(row.amount),
    }));
};

/**
 * 增加一筆 RPG 交易資料 到 SQL 資料庫
 */
export async function add_transaction(transaction: TransactionsInfo): Promise<void> {
    const table_name = "rpg_transactions" as const satisfies typeof TABLES[number];
    const { timestamp, original_user, target_user, type, amount } = transaction;

    const command = `
        INSERT INTO ${table_name} (created_at, original_user, target_user, type, amount)
        VALUES ($1, $2, $3, $4, $5::bigint)
    `;

    const timestamptz = new Date(timestamp * 1000);

    const pool = getPool();
    await pool.query(
        command,
        [
            timestamptz,
            original_user,
            target_user,
            type,
            amount,
        ],
    );
};

// #endregion [rpg_transactions]

// #region [rpg_cooldowns]

/**
 * 讀取某個冷卻 key 的最後執行時間
 */
export async function load_cooldown(userid: string, cooldown_key: string): Promise<Date | null> {
    const table_name = "rpg_cooldowns" as const satisfies typeof TABLES[number];

    const command = `
        SELECT last_run_at
        FROM ${table_name}
        WHERE user_id = $1 AND cooldown_key = $2
        LIMIT 1
    `;

    const pool = getPool();
    const { rows } = await pool.query(
        command,
        [userid, cooldown_key],
    ) as { rows: import("./tables").RPGCooldownsSQLRow[] };

    return rows.length ? rows[0].last_run_at : null;
};

/**
 * 讀取所有冷卻的數據
 */
export async function get_cooldowns(userid: string): Promise<Partial<Record<RPGCooldownKeys, Date>>> {
    const table_name = "rpg_cooldowns" as const satisfies typeof TABLES[number];

    const command = `
        SELECT cooldown_key, last_run_at
        FROM ${table_name}
        WHERE user_id = $1
    `;

    const pool = getPool();
    const { rows } = await pool.query(
        command,
        [userid],
    ) as { rows: import("./tables").RPGCooldownsSQLRow[] };

    return rows.reduce((acc, cooldowns) => {
        acc[cooldowns.cooldown_key] = cooldowns.last_run_at;
        return acc;
    }, {} as { [cooldown_key: string]: Date })
};

/**
 * 更新某個冷卻 key 的最後執行時間
 */
export async function set_cooldown(userid: string, cooldown_key: string, last_run_at: Date): Promise<void> {
    const table_name = "rpg_cooldowns" as const satisfies typeof TABLES[number];

    const command = `
        INSERT INTO ${table_name} (user_id, cooldown_key, last_run_at)
        VALUES ($1::bigint, $2::text, $3::timestamptz)
        ON CONFLICT (user_id, cooldown_key)
        DO UPDATE SET last_run_at = EXCLUDED.last_run_at
    `;

    const pool = getPool();
    await pool.query(
        command,
        [userid, cooldown_key, last_run_at],
    );
};

// #endregion [rpg_cooldowns]

// #region [rpg_user_counts]

export async function get_count(count_key: string, userid: string): Promise<number | null> {
    const table_name = "rpg_user_counts" as const satisfies typeof TABLES[number];

    const command = `
        SELECT count_value
        FROM ${table_name}
        WHERE user_id = $1 AND count_key = $2
        LIMIT 1
    `;

    const pool = getPool();
    const { rows } = await pool.query(
        command,
        [userid, count_key],
    ) as { rows: { count_value: number }[] };

    return rows[0]?.count_value ?? null;
};

export async function set_count(userid: string, count_key: string, count: number) {
    const table_name = "rpg_user_counts" as const satisfies typeof TABLES[number];

    const command = `
        INSERT INTO ${table_name} (user_id, count_key, count_value)
        VALUES ($1, $2, $3)
        ON CONFLICT (user_id, count_key)
        DO UPDATE SET
            count_value = EXCLUDED.count_value
    `;

    const pool = getPool();
    await pool.query(
        command,
        [userid, count_key, count],
    );
};

/**
 * 讀取使用者的所有計數
 */
export async function load_user_counts(userid: string): Promise<Record<string, number>> {
    const table_name = "rpg_user_counts" as const satisfies typeof TABLES[number];

    const command = `
        SELECT count_key, count_value
        FROM ${table_name}
        WHERE user_id = $1
    `;

    const pool = getPool();
    const { rows } = await pool.query(
        command,
        [userid],
    ) as { rows: import("./tables.ts").RPGUserCountsSQLRow[] };

    return rows.reduce((acc, row) => {
        acc[row.count_key] = Number(row.count_value);
        return acc;
    }, {} as Record<string, number>);
};

/**
 * 保存使用者的所有計數
 */
export async function save_user_counts(userid: string, counts: Record<string, number>): Promise<void> {
    const table_name = "rpg_user_counts" as const satisfies typeof TABLES[number];

    const command = `
        WITH deleted AS (
            DELETE FROM ${table_name}
            WHERE user_id = $1::bigint
                AND count_key != ALL($2::text[])
        )
        INSERT INTO ${table_name} (user_id, count_key, count_value)
        SELECT $1::bigint, count_key, count_value::int
        FROM UNNEST($2::text[], $3::int[]) AS t(count_key, count_value)
        ON CONFLICT (user_id, count_key)
            DO UPDATE SET count_value = EXCLUDED.count_value
    `;

    const entries = Object.entries(counts);

    const keys = entries.map(([key]) => key);
    const values = entries.map(([, value]) => value);

    const pool = getPool();
    await pool.query(
        command,
        [userid, keys, values],
    );
};

// #endregion [rpg_user_counts]

// #region [rpg_user_privacy]

/**
 * 讀取使用者的隱私設定
 */
export async function load_user_privacy(userid: string): Promise<string[]> {
    const table_name = "rpg_user_privacy" as const satisfies typeof TABLES[number];

    const command = `
        SELECT privacy_key
        FROM ${table_name}
        WHERE user_id = $1
    `;

    const pool = getPool();
    const { rows } = await pool.query(
        command,
        [userid],
    ) as { rows: RPGUserPrivacySQLRow[] };

    return rows.map(row => row.privacy_key);
};

/**
 * 保存使用者的隱私設定
 */
export async function save_user_privacy(userid: string, privacy: string[]): Promise<void> {
    const table_name = "rpg_user_privacy" as const satisfies typeof TABLES[number];

    const client = await connectPool();
    await client.begin();

    try {
        // 先清空該使用者的所有隱私設定
        await client.query(`
            DELETE FROM ${table_name}
            WHERE user_id = $1`,
            [userid],
        );

        if (privacy.length) {
            const command = `
                INSERT INTO ${table_name} (user_id, privacy_key)
                SELECT $1::bigint, privacy_key
                FROM UNNEST($2::text[]) AS t(privacy_key)
            `;

            await client.query(
                command,
                [userid, privacy],
            );
        };

        await client.commit();
    } catch (error) {
        await client.rollback();
        throw error;
    } finally {
        client.release();
    };
};

/**
 * 刪除使用者的所有隱私設定
 */
export async function delete_user_privacy(userid: string): Promise<void> {
    const table_name = "rpg_user_privacy" as const satisfies typeof TABLES[number];

    const command = `
        DELETE FROM ${table_name}
        WHERE user_id = $1
    `;

    const pool = getPool();
    await pool.query(
        command,
        [userid],
    );
};

export async function in_privacy(userid: string, key: RPGPrivacy): Promise<boolean> {
    const table_name = "rpg_user_privacy" as const satisfies typeof TABLES[number];

    const command = `
        SELECT EXISTS (
            SELECT 1
            FROM ${table_name}
            WHERE user_id = $1
                AND privacy_key = $2
        ) AS exists
    `;

    const pool = getPool();
    const { rows } = await pool.query<{ exists: boolean }>(
        command,
        [userid, key],
    );

    return rows[0]?.exists ?? false;
};

// #endregion [rpg_user_privacy]

// #region [rpg_auto_eat]

/**
 * 事務內版本：假設呼叫端已上 advisory lock，且處於 transaction 中。
 */
async function _addAutoEatTx(client: import("pg").PoolClient, userid: string, itemid: string): Promise<boolean> {
    const command = `
        INSERT INTO rpg_auto_eat (user_id, position, item_id)
        SELECT $1,
            COALESCE(MAX(position), 0) + 1,
            $2
        FROM rpg_auto_eat
        WHERE user_id = $1
            AND NOT EXISTS (
                SELECT 1 FROM rpg_auto_eat
                WHERE user_id = $1 AND item_id = $2
            )
        ON CONFLICT (user_id, item_id) DO NOTHING
        RETURNING position
    `;
    const { rowCount } = await client.query(command, [userid, itemid]);
    return (rowCount ?? 0) > 0;
};

/**
 * 事務內版本：假設呼叫端已上 advisory lock。
 */
async function _removeAutoEatTx(client: import("pg").PoolClient, userid: string, itemid: string): Promise<boolean> {
    const del = `
        DELETE FROM rpg_auto_eat
        WHERE user_id = $1 AND item_id = $2
        RETURNING position
    `;
    const { rows, rowCount } = await client.query(del, [userid, itemid]);
    if ((rowCount ?? 0) === 0) return false;

    const removedPosition = rows[0].position;

    await client.query(
        `
        UPDATE rpg_auto_eat
        SET position = position - 1
        WHERE user_id = $1 AND position > $2
        `,
        [userid, removedPosition],
    );

    return true;
};

/**
 * 將使用者的自動進食順序同步為 newOrder。
 *
 * - DB 有、newOrder 沒有 → 移除
 * - newOrder 有、DB 沒有 → 依 newOrder 順序追加到最後
 * - 已在 DB 且也在 newOrder → 原地保留（不重排，因為 add 只追加到最後）
 */
export async function syncAutoEatOrder(userid: string, newOrder: import("../rpg").FoodKey[]): Promise<{ added: import("../rpg").FoodKey[]; removed: import("../rpg").FoodKey[]; }> {
    // 1. 去重（避免 UNIQUE(user_id, item_id) 撞）
    //    Set 保序：以第一次出現為準
    const dedupedNew = [...new Set(newOrder)];

    const table_name = "rpg_auto_eat" as const satisfies typeof TABLES[number];
    const client = await connectPool();

    await client.init(table_name);
    return await client.withTransaction(async () => {
        // 2. 上鎖：整個 sync 期間序列化同一 user 的 add/remove/reorder
        await client.query(
            "SELECT pg_advisory_xact_lock(hashtext($1)::int)",
            [userid],
        );

        // 3. 讀目前狀態
        const { rows } = await client.query(
            `
            SELECT item_id FROM rpg_auto_eat
            WHERE user_id = $1
            ORDER BY position ASC
            `,
            [userid],
        );
        const current = rows.map((r) => r.item_id);
        const currentSet = new Set(current);
        const newSet = new Set(dedupedNew);

        // 4. 計算 diff
        const toRemove = current.filter((id) => !newSet.has(id));
        const toAdd = dedupedNew.filter((id) => !currentSet.has(id));

        // 5. 先 remove
        for (const itemid of toRemove) {
            await _removeAutoEatTx(client, userid, itemid);
        };

        // 6. 再 add（依 newOrder 的相對順序追加到最後）
        for (const itemid of toAdd) {
            await _addAutoEatTx(client, userid, itemid);
        };

        return { added: toAdd, removed: toRemove };
    });
}

export async function getAutoEatOrder(userid: string): Promise<import("../rpg").FoodKey[]> {
    const table_name = "rpg_auto_eat" as const satisfies typeof TABLES[number];

    const command = `
        SELECT item_id
        FROM ${table_name}
        WHERE user_id = $1
        ORDER BY position ASC
    `;

    const pool = getPool();
    const { rows } = await pool.query(
        command,
        [userid],
    ) as { rows: { item_id: import("../rpg").FoodKey }[] };

    return rows.map((row) => row.item_id);
};

export async function hasAutoEat(userid: string, itemid: import("../rpg").FoodKey): Promise<boolean> {
    const command = `
        SELECT 1
        FROM rpg_auto_eat
        WHERE user_id = $1 AND item_id = $2
        LIMIT 1
    `;

    const pool = getPool();
    const { rowCount } = await pool.query(
        command,
        [userid, itemid]
    );

    return !!rowCount;
};

export async function addAutoEat(userid: string, itemid: import("../rpg").FoodKey): Promise<boolean> {
    const table_name = "rpg_auto_eat" as const satisfies typeof TABLES[number];
    const client = await connectPool();

    await client.init(table_name);
    return await client.withTransaction(async () => {
        await client.query(
            "SELECT pg_advisory_xact_lock(hashtext($1)::int)",
            [userid],
        );
        return await _addAutoEatTx(client, userid, itemid);
    });
};

export async function removeAutoEat(userid: string, itemid: import("../rpg").FoodKey): Promise<boolean> {
    const table_name = "rpg_auto_eat" as const satisfies typeof TABLES[number];
    const client = await connectPool();

    await client.init(table_name);
    return await client.withTransaction(async () => {
        await client.query(
            "SELECT pg_advisory_xact_lock(hashtext($1)::int)",
            [userid],
        );
        return await _removeAutoEatTx(client, userid, itemid);
    });
};

/**
 * 將某個 item 移動到指定 position，其餘項目自動遞補/後移。
 *
 * - position 會被 clamp 到 [1, 目前總數]
 * - item 不存在 → 回傳 false
 * - 位置沒變 → 回傳 true（no-op）
 * - 其他正常情況 → 回傳 true
 *
 * Returns: Modified?
 */
export async function reorderAutoEat(userid: string, itemid: string, position: number): Promise<boolean> {
    const table_name = "rpg_auto_eat" as const satisfies typeof TABLES[number];
    const client = await connectPool();

    await client.init(table_name);
    return await client.withTransaction(async () => {
        // 1. 鎖該 user，序列化同一 user 的所有順序操作
        await client.query(
            "SELECT pg_advisory_xact_lock(hashtext($1)::int)",
            [userid],
        );

        // 2. 對這個 transaction 開啟 PK 延遲檢查
        //    這樣互推 position 的中間狀態撞 PK 也不會報錯
        await client.query("SET CONSTRAINTS rpg_auto_eat_pkey DEFERRED");

        // 3. 一次拿到目前所有 item 及數量
        const { rows } = await client.query(`
            SELECT item_id, position
            FROM rpg_auto_eat
            WHERE user_id = $1
            ORDER BY position ASC
            `,
            [userid],
        );

        const total = rows.length;
        if (total === 0) return false;

        const current = rows.find((r) => r.item_id === itemid);
        if (!current) return false;

        const oldPosition = current.position;

        // 4. clamp 目標位置到合法範圍
        const newPosition = Math.max(1, Math.min(position, total));

        // 5. 位置沒變 → 不用做任何事
        if (newPosition === oldPosition) return true;

        // 6. 把被擠開的區段整體平移
        if (newPosition < oldPosition) {
            // 往上移：newPosition .. oldPosition-1 全部 +1
            await client.query(`
                UPDATE rpg_auto_eat
                SET position = position + 1
                WHERE user_id = $1
                    AND position >= $2
                    AND position < $3
                `,
                [userid, newPosition, oldPosition],
            );
        } else {
            // 往下移：oldPosition+1 .. newPosition 全部 -1
            await client.query(`
                UPDATE rpg_auto_eat
                SET position = position - 1
                WHERE user_id = $1
                    AND position > $2
                    AND position <= $3`,
                [userid, oldPosition, newPosition],
            );
        }

        // 7. 把目標 item 放到新位置
        await client.query(`
            UPDATE rpg_auto_eat
            SET position = $3
            WHERE user_id = $1
                AND item_id = $2
            `,
            [userid, itemid, newPosition],
        );

        return true;
    });
};

/**
 * 整份覆寫自動進食順序
 */
export async function setAutoEatOrder(userid: string, foodKeys: import("../rpg").FoodKey[]): Promise<void> {
    const table_name = "rpg_auto_eat" as const satisfies typeof TABLES[number];

    // 應用層去重：保留第一次出現的位置（避免 (user_id, item_id) UNIQUE 衝突）
    const seen = new Set();
    const unique: FoodKey[] = [];
    for (const key of foodKeys) {
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push(key);
    };

    const client = await connectPool();
    await client.init(table_name)
    try {
        await client.begin();

        await client.query(
            `DELETE FROM ${table_name} WHERE user_id = $1`,
            [userid],
        );

        if (unique.length) {
            await client.query(
                `
                INSERT INTO ${table_name} (user_id, item_id, position)
                SELECT $1, item_id, ord
                FROM unnest($2::text[]) WITH ORDINALITY AS t(item_id, ord)
                `,
                [userid, unique],
            );
        };

        await client.commit();
    } catch (err) {
        await client.rollback();
        throw err;
    } finally {
        client.release();
    };
};

// #endregion [rpg_auto_eat]

// #region [rpg_partner]

export interface Intimacy {
    lvl: number,
    xp: number,
};

export async function load_partner(userid: string): Promise<RPGPartner> {
    const table_name = "rpg_partner" as const satisfies typeof TABLES[number];

    const pool = getPool();
    const { rows } = await pool.query<RPGPartnerSQLRow>(`
        SELECT boss_id, member_id, last_fed_at
        FROM ${table_name}
        WHERE boss_id = $1::bigint
            OR member_id = $1::bigint
    `, [userid],
    );

    return new RPGPartner(userid, rows);
};

export async function set_partner_feed_time(userid: string): Promise<void> {
    const table_name = "rpg_partner" as const satisfies typeof TABLES[number];

    const pool = getPool();
    await pool.query(`
        UPDATE ${table_name}
        SET last_fed_at = NOW()
        WHERE member_id = $1;
    `, [userid],
    );
};

// #endregion [rpg_partner]

// #region [rpg_intimacy]

function orderPair(a: string, b: string): [string, string] {
    return BigInt(a) < BigInt(b) ? [a, b] : [b, a];
};

export async function get_intimacy(userA: string, userB: string): Promise<Intimacy> {
    const table_name = "rpg_intimacy" as const satisfies typeof TABLES[number];

    if (userA === userB) throw new Error("two users must be different");

    const pool = getPool();
    const [low, high] = orderPair(userA, userB);
    const { rows } = await pool.query<{
        intimacy_lvl: number;
        intimacy_xp: number;
    }>(`
        SELECT intimacy_lvl, intimacy_xp
        FROM ${table_name}
        WHERE user_id_low = $1::bigint AND user_id_high = $2::bigint
        LIMIT 1
    `, [low, high],
    );

    const row = rows[0];
    if (!row) {
        return { lvl: 0, xp: 0 };
    };

    return {
        lvl: Number(row.intimacy_lvl),
        xp: Number(row.intimacy_xp),
    };
};

export async function set_intimacy(
    userA: string,
    userB: string,
    intimacy: Intimacy,
): Promise<void> {
    const table_name = "rpg_intimacy" as const satisfies typeof TABLES[number];

    if (userA === userB) {
        throw new Error("Cannot set intimacy with self");
    };

    const { lvl, xp } = intimacy;

    if (!Number.isInteger(lvl) || lvl < 0) {
        throw new Error("Intimacy level must be a non-negative integer");
    };
    if (!Number.isInteger(xp) || xp < 0) {
        throw new Error("Intimacy XP must be a non-negative integer");
    };

    const pool = getPool();
    const [low, high] = orderPair(userA, userB);
    await pool.query(`
        INSERT INTO ${table_name} (user_id_low, user_id_high, intimacy_lvl, intimacy_xp)
        VALUES ($1::bigint, $2::bigint, $3::smallint, $4::integer)
        ON CONFLICT (user_id_low, user_id_high)
        DO UPDATE SET   intimacy_lvl = EXCLUDED.intimacy_lvl,
                        intimacy_xp  = EXCLUDED.intimacy_xp
    `, [low, high, lvl, xp],
    );
};

/** @returns {Promise<number>} added random xp */
export async function add_random_intimacy(
    userA: string,
    userB: string,
    food_hunger: ValueOf<typeof food_data>,
): Promise<number> {
    const [min, maxInclusive] = random_intimacy_range;

    const intimacy = await get_intimacy(userA, userB);
    const { lvl, xp: current_xp } = intimacy;
    const randomXP = randint(min, maxInclusive);
    const xpToAdd = (
        base_intimacy_xp +
        randomXP +
        (intimacy_xp_boost_food * (Number(food_hunger) || 0)) +
        (intimacy_xp_boost_lvl * lvl)
    );

    intimacy.xp = current_xp + xpToAdd;
    while (true) {
        const upgradeReq = get_upgrade_xp_amount(intimacy.lvl);
        if (intimacy.xp < upgradeReq) break;
        intimacy.xp -= upgradeReq;
        intimacy.lvl += 1;
    };

    await set_intimacy(userA, userB, intimacy);
    return xpToAdd;
};

export async function get_intimacies_with(
    userId: string,
    otherIds: string[],
): Promise<Map<string, Intimacy>> {
    const table_name = "rpg_intimacy" as const satisfies typeof TABLES[number];

    const result = new Map<string, Intimacy>();
    if (!otherIds.length) return result;

    const pool = getPool();
    const { rows } = await pool.query<{
        user_id_low: string;
        user_id_high: string;
        intimacy_lvl: number;
        intimacy_xp: number;
    }>(`
        SELECT user_id_low, user_id_high, intimacy_lvl, intimacy_xp
        FROM ${table_name}
        WHERE (user_id_low  = $1::bigint AND user_id_high = ANY($2::bigint[]))
            OR (user_id_high = $1::bigint AND user_id_low  = ANY($2::bigint[]))
    `, [userId, otherIds],
    );

    for (const row of rows) {
        const other = row.user_id_low === userId
            ? row.user_id_high
            : row.user_id_low;

        result.set(other, {
            lvl: Number(row.intimacy_lvl),
            xp: Number(row.intimacy_xp),
        });
    };

    // 沒記錄的補 0
    for (const id of otherIds) {
        if (!result.has(id)) result.set(id, { lvl: 0, xp: 0 });
    };

    return result;
};

// #endregion [rpg_intimacy]

// #region [rpg_feed_settings]

export async function load_feed_settings(
    userid: string,
    setting_type?: FeedSettingType,
): Promise<string[]> {
    const table_name = "rpg_feed_settings" as const satisfies typeof TABLES[number];
    let command = `
        SELECT target_id
        FROM ${table_name}
        WHERE user_id = $1
    `;
    const params: string[] = [userid];

    if (setting_type) {
        command += ` AND setting_type = $2`;
        params.push(setting_type);
    };

    const pool = getPool();
    const { rows } = await pool.query(command, params) as { rows: RPGFeedSettingsSQLRow[] };
    return rows.map(r => r.target_id);
};

export async function set_feed_settings(
    userid: string,
    setting_type: FeedSettingType,
    target_ids: string[],
): Promise<void> {
    const table_name = "rpg_feed_settings" as const satisfies typeof TABLES[number];
    const client = await connectPool();

    try {
        await client.begin();

        await client.query(`
            DELETE FROM ${table_name}
            WHERE user_id = $1
                AND setting_type = $2`,
            [userid, setting_type],
        );

        if (target_ids.length) {
            await client.query(
                `
                INSERT INTO ${table_name} (user_id, setting_type, target_id)
                SELECT $1, $2, target_id
                FROM UNNEST($3::bigint[]) AS target_id
                `,
                [userid, setting_type, target_ids],
            );
        };

        await client.commit();
    } catch (err) {
        await client.rollback();
        throw err;
    } finally {
        client.release();
    };
};

export async function add_feed_setting(
    userid: string,
    setting_type: FeedSettingType,
    target_id: string,
): Promise<boolean> {
    const table_name = "rpg_feed_settings" as const satisfies typeof TABLES[number];

    const pool = getPool();
    const { rowCount } = await pool.query(`
        INSERT INTO ${table_name} (user_id, setting_type, target_id)
        VALUES ($1, $2, $3)
        ON CONFLICT (user_id, setting_type, target_id) DO NOTHING
        RETURNING *
    `,
        [userid, setting_type, target_id],
    );

    return (rowCount ?? 0) > 0;
};

export async function remove_feed_setting(
    userid: string,
    setting_type: FeedSettingType,
    target_id: string,
): Promise<boolean> {
    const table_name = "rpg_feed_settings" as const satisfies typeof TABLES[number];

    const pool = getPool();
    const { rowCount } = await pool.query(`
        DELETE FROM ${table_name}
        WHERE user_id = $1
            AND setting_type = $2
            AND target_id = $3
    `,
        [userid, setting_type, target_id],
    );

    return (rowCount ?? 0) > 0;
};

export async function remove_whole_feed_setting(
    userid: string,
    target_id: string,
): Promise<boolean> {
    const table_name = "rpg_feed_settings" as const satisfies typeof TABLES[number];

    const pool = getPool();
    const { rowCount } = await pool.query(`
        DELETE FROM ${table_name}
        WHERE (user_id = $1 OR target_id = $1)
            AND (target_id = $2 OR user_id = $2)
    `,
        [userid, target_id],
    );

    return (rowCount ?? 0) > 0;
};

// #endregion [rpg_feed_settings]
