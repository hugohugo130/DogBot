import type {
    ValueOf,
} from "../types.d.ts";
import {
    get_logger,
} from "../logger.js";
import {
    connectPool,
    getPool,
    type PoolClient,
} from "./db.ts";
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
    type SQLTable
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

// #region [rpg_users]

export async function load_rpg_data(userid: string): Promise<RPGData> {
    const table_name = "rpg_users" as const satisfies SQLTable;

    const command = `
        SELECT *
        FROM ${table_name}
        WHERE user_id = $1
        LIMIT 1
    `;

    type Row = Omit<import("./tables").RPGUsersSQLRow, "user_id">;

    const pool = getPool();
    const { rows } = await pool.query<Row>(
        command,
        [userid],
    );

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
    const table_name = "rpg_users" as const satisfies SQLTable;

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
    const table_name = "rpg_users" as const satisfies SQLTable;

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
    const table_name = "inventory" as const satisfies SQLTable;

    const command = `
        SELECT item_id, amount
        FROM ${table_name}
        WHERE user_id = $1;
    `;

    const pool = getPool();
    const { rows } = await pool.query<import("./tables").InventorySQLRow>(
        command,
        [userid],
    );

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
    const table_name = "inventory" as const satisfies SQLTable;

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
function assertTransferAmount(amount: number): void {
    if (!Number.isSafeInteger(amount) || amount <= 0) {
        throw new Error("Amount must be a positive safe integer");
    };
};

async function ensureRpgUsers(client: PoolClient, userIds: string[]): Promise<void> {
    const uniqueIds = [...new Set(userIds)];
    const params = uniqueIds.map((_, i) => `($${i + 1}::bigint)`);
    await client.query(`
        INSERT INTO rpg_users (user_id)
        VALUES ${params.join(", ")}
        ON CONFLICT (user_id) DO NOTHING
    `, uniqueIds);
};

async function lockRpgUserMoney(client: PoolClient, userIds: string[]): Promise<Map<string, number>> {
    const sortedIds = [...new Set(userIds)].sort((a, b) => {
        const na = BigInt(a);
        const nb = BigInt(b);
        return na < nb ? -1 : na > nb ? 1 : 0;
    });

    const balances = new Map<string, number>();
    for (const userId of sortedIds) {
        const { rows } = await client.query(`
            SELECT money
            FROM rpg_users
            WHERE user_id = $1::bigint
            FOR UPDATE
        `, [userId]);

        if (!rows.length) {
            throw new Error("Failed to lock user money rows");
        };
        balances.set(userId, Number(rows[0].money));
    };

    return balances;
};

async function insertTransactionRecord(client: PoolClient, original_user: string, target_user: string, type: string, amount: number): Promise<void> {
    await client.query(`
        INSERT INTO rpg_transactions (created_at, original_user, target_user, type, amount)
        VALUES (now(), $1, $2, $3, $4::bigint)
    `, [original_user, target_user, type, amount]);
};

/**
 * 從 SQL 資料庫中 讀取 RPG 交易資料
 */
export async function load_transactions(userid: string, amount: number = 10): Promise<TransactionsInfo[]> {
    const table_name = "rpg_transactions" as const satisfies SQLTable;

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
    const { rows } = await pool.query<import("./tables").RPGTransactionsSQLRow>(
        command,
        [userid],
    );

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
    const table_name = "rpg_transactions" as const satisfies SQLTable;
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

export async function transfer_money_between_users({ from_user_id, to_user_id, amount, type }: {
    from_user_id: string;
    to_user_id: string;
    amount: number;
    type: string;
}): Promise<{
    from_money: number;
    to_money: number;
}> {
    assertTransferAmount(amount);
    if (from_user_id === to_user_id) throw new Error("Cannot transfer money to yourself");

    const client = await connectPool();
    return await client.withTransaction(async () => {
        await ensureRpgUsers(client, [from_user_id, to_user_id]);
        const balances = await lockRpgUserMoney(client, [from_user_id, to_user_id]);

        if ((balances.get(from_user_id) ?? 0) < amount) {
            throw new Error("Insufficient balance");
        };

        await client.query(`
            UPDATE rpg_users
            SET money = money - $2::bigint
            WHERE user_id = $1::bigint
                AND money >= $2::bigint
        `, [from_user_id, amount]);
        await client.query(`
            UPDATE rpg_users
            SET money = money + $2::bigint
            WHERE user_id = $1::bigint
        `, [to_user_id, amount]);
        await insertTransactionRecord(client, `<@${from_user_id}>`, `<@${to_user_id}>`, type, amount);

        return {
            from_money: (balances.get(from_user_id) ?? 0) - amount,
            to_money: (balances.get(to_user_id) ?? 0) + amount,
        };
    });
};

export async function execute_shop_purchase({ buyer_id, seller_id, item_id, amount, price }: {
    buyer_id: string;
    seller_id: string;
    item_id: string;
    amount: number;
    price: number;
}): Promise<{
    buyer_money: number;
    seller_money: number;
    buyer_item_amount: number;
}> {
    assertTransferAmount(amount);
    assertTransferAmount(price);
    if (buyer_id === seller_id) throw new Error("Cannot buy from yourself");

    const total_price = amount * price;
    if (!Number.isSafeInteger(total_price) || total_price <= 0) {
        throw new Error("Invalid total price");
    };

    const client = await connectPool();
    return await client.withTransaction(async () => {
        await ensureRpgUsers(client, [buyer_id, seller_id]);
        const balances = await lockRpgUserMoney(client, [buyer_id, seller_id]);

        if ((balances.get(buyer_id) ?? 0) < total_price) {
            throw new Error("Insufficient balance");
        };

        await client.query(`
            UPDATE rpg_users
            SET money = money - $2::bigint
            WHERE user_id = $1::bigint
                AND money >= $2::bigint
        `, [buyer_id, total_price]);
        await client.query(`
            UPDATE rpg_users
            SET money = money + $2::bigint
            WHERE user_id = $1::bigint
        `, [seller_id, total_price]);

        const inventoryRes = await client.query(`
            INSERT INTO inventory (user_id, item_id, amount)
            VALUES ($1::bigint, $2::text, $3::bigint)
            ON CONFLICT (user_id, item_id)
                DO UPDATE SET amount = inventory.amount + EXCLUDED.amount
            RETURNING amount
        `, [buyer_id, item_id, amount]);
        if (!inventoryRes.rows.length) {
            throw new Error("Failed to add purchased item");
        };

        await insertTransactionRecord(client, `<@${buyer_id}>`, `<@${seller_id}>`, "購買物品付款", total_price);

        return {
            buyer_money: (balances.get(buyer_id) ?? 0) - total_price,
            seller_money: (balances.get(seller_id) ?? 0) + total_price,
            buyer_item_amount: Number(inventoryRes.rows[0].amount),
        };
    });
};

export async function execute_system_sale({ user_id, item_id, amount, total_price }: {
    user_id: string;
    item_id: string;
    amount: number;
    total_price: number;
}): Promise<{
    user_money: number;
    remaining_item_amount: number;
}> {
    assertTransferAmount(amount);
    assertTransferAmount(total_price);

    const client = await connectPool();
    return await client.withTransaction(async () => {
        await ensureRpgUsers(client, [user_id]);

        const inventoryRes = await client.query(`
            UPDATE inventory
            SET amount = amount - $3::bigint
            WHERE user_id = $1::bigint
                AND item_id = $2::text
                AND amount >= $3::bigint
            RETURNING amount
        `, [user_id, item_id, amount]);
        if (inventoryRes.rowCount === 0) {
            throw new Error("Not enough item");
        };

        const moneyRes = await client.query(`
            UPDATE rpg_users
            SET money = money + $2::bigint
            WHERE user_id = $1::bigint
            RETURNING money
        `, [user_id, total_price]);
        if (!moneyRes.rows.length) {
            throw new Error("Failed to credit sale proceeds");
        };

        await insertTransactionRecord(client, "系統", `<@${user_id}>`, "出售物品所得", total_price);

        return {
            user_money: Number(moneyRes.rows[0].money),
            remaining_item_amount: Number(inventoryRes.rows[0].amount),
        };
    });
};

// #endregion [rpg_transactions]

// #region [rpg_cooldowns]

/**
 * 讀取某個冷卻 key 的最後執行時間
 */
export async function load_cooldown(userid: string, cooldown_key: string): Promise<Date | null> {
    const table_name = "rpg_cooldowns" as const satisfies SQLTable;

    const command = `
        SELECT last_run_at
        FROM ${table_name}
        WHERE user_id = $1 AND cooldown_key = $2
        LIMIT 1
    `;

    const pool = getPool();
    const { rows } = await pool.query<import("./tables").RPGCooldownsSQLRow>(
        command,
        [userid, cooldown_key],
    );

    return rows.length ? rows[0].last_run_at : null;
};

/**
 * 讀取所有冷卻的數據
 */
export async function get_cooldowns(userid: string): Promise<Partial<Record<RPGCooldownKeys, Date>>> {
    const table_name = "rpg_cooldowns" as const satisfies SQLTable;

    const command = `
        SELECT cooldown_key, last_run_at
        FROM ${table_name}
        WHERE user_id = $1
    `;

    const pool = getPool();
    const { rows } = await pool.query<import("./tables").RPGCooldownsSQLRow>(
        command,
        [userid],
    );

    return rows.reduce((acc, cooldowns) => {
        acc[cooldowns.cooldown_key] = cooldowns.last_run_at;
        return acc;
    }, {} as { [cooldown_key: string]: Date })
};

/**
 * 更新某個冷卻 key 的最後執行時間
 */
export async function set_cooldown(userid: string, cooldown_key: string, last_run_at: Date): Promise<void> {
    const table_name = "rpg_cooldowns" as const satisfies SQLTable;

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

/**
 * 原子佔用冷卻：僅在沒有記錄或冷卻已過期時才寫入新的 last_run_at。
 * 平行請求中只有一個能成功佔用，其餘回傳 false。
 */
export async function try_claim_cooldown(userid: string, cooldown_key: string, cooldown_seconds: number): Promise<boolean> {
    if (!Number.isFinite(cooldown_seconds) || cooldown_seconds < 0) return false;

    const table_name = "rpg_cooldowns" as const satisfies SQLTable;

    const command = `
        INSERT INTO ${table_name} (user_id, cooldown_key, last_run_at)
        VALUES ($1::bigint, $2::text, now())
        ON CONFLICT (user_id, cooldown_key)
        DO UPDATE SET last_run_at = EXCLUDED.last_run_at
        WHERE ${table_name}.last_run_at <= now() - interval '1 second' * $3::bigint
        RETURNING last_run_at
    `;

    const pool = getPool();
    const { rows } = await pool.query<{ last_run_at: Date }>(
        command,
        [userid, cooldown_key, Math.floor(cooldown_seconds)],
    );

    return rows.length > 0;
};

// #endregion [rpg_cooldowns]

// #region [rpg_user_counts]

export async function get_count(count_key: string, userid: string): Promise<number | null> {
    const table_name = "rpg_user_counts" as const satisfies SQLTable;

    const command = `
        SELECT count_value
        FROM ${table_name}
        WHERE user_id = $1 AND count_key = $2
        LIMIT 1
    `;

    const pool = getPool();
    const { rows } = await pool.query<{ count_value: number }>(
        command,
        [userid, count_key],
    );

    return rows[0]?.count_value ?? null;
};

export async function set_count(userid: string, count_key: string, count: number) {
    const table_name = "rpg_user_counts" as const satisfies SQLTable;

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
 * 原子增加計數，成功時回傳增加後的值。
 */
export async function increment_count(userid: string, count_key: string): Promise<number> {
    const table_name = "rpg_user_counts" as const satisfies SQLTable;

    const command = `
        INSERT INTO ${table_name} (user_id, count_key, count_value)
        VALUES ($1::bigint, $2::text, 1)
        ON CONFLICT (user_id, count_key)
        DO UPDATE SET count_value = ${table_name}.count_value + 1
        RETURNING count_value
    `;

    const pool = getPool();
    const { rows } = await pool.query<{ count_value: number }>(
        command,
        [userid, count_key],
    );

    return rows[0]?.count_value ?? 0;
};

/**
 * 讀取使用者的所有計數
 */
export async function load_user_counts(userid: string): Promise<Record<string, number>> {
    const table_name = "rpg_user_counts" as const satisfies SQLTable;

    const command = `
        SELECT count_key, count_value
        FROM ${table_name}
        WHERE user_id = $1
    `;

    const pool = getPool();
    const { rows } = await pool.query<import("./tables").RPGUserCountsSQLRow>(
        command,
        [userid],
    );

    return rows.reduce((acc, row) => {
        acc[row.count_key] = Number(row.count_value);
        return acc;
    }, {} as Record<string, number>);
};

/**
 * 保存使用者的所有計數
 */
export async function save_user_counts(userid: string, counts: Record<string, number>): Promise<void> {
    const table_name = "rpg_user_counts" as const satisfies SQLTable;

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
    const table_name = "rpg_user_privacy" as const satisfies SQLTable;

    const command = `
        SELECT privacy_key
        FROM ${table_name}
        WHERE user_id = $1
    `;

    const pool = getPool();
    const { rows } = await pool.query<RPGUserPrivacySQLRow>(
        command,
        [userid],
    );

    return rows.map(row => row.privacy_key);
};

/**
 * 保存使用者的隱私設定
 */
export async function save_user_privacy(userid: string, privacy: string[]): Promise<void> {
    const table_name = "rpg_user_privacy" as const satisfies SQLTable;

    const client = await connectPool();

    try {
        await client.begin();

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
        try {
            await client.rollback();
        } catch { /* 保留原始錯誤 */ };
        throw error;
    } finally {
        client.release();
    };
};

/**
 * 刪除使用者的所有隱私設定
 */
export async function delete_user_privacy(userid: string): Promise<void> {
    const table_name = "rpg_user_privacy" as const satisfies SQLTable;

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
    const table_name = "rpg_user_privacy" as const satisfies SQLTable;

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
async function _addAutoEatTx(client: PoolClient, userid: string, itemid: string): Promise<boolean> {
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
async function _removeAutoEatTx(client: PoolClient, userid: string, itemid: string): Promise<boolean> {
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
export async function syncAutoEatOrder(userid: string, newOrder: FoodKey[]): Promise<{ added: FoodKey[]; removed: FoodKey[]; }> {
    // 1. 去重（避免 UNIQUE(user_id, item_id) 撞）
    //    Set 保序：以第一次出現為準
    const dedupedNew = [...new Set(newOrder)];

    const table_name = "rpg_auto_eat" as const satisfies SQLTable;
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

export async function getAutoEatOrder(userid: string): Promise<FoodKey[]> {
    const table_name = "rpg_auto_eat" as const satisfies SQLTable;

    const command = `
        SELECT item_id
        FROM ${table_name}
        WHERE user_id = $1
        ORDER BY position ASC
    `;

    const pool = getPool();
    const { rows } = await pool.query<{ item_id: FoodKey }>(
        command,
        [userid],
    );

    return rows.map((row) => row.item_id);
};

export async function hasAutoEat(userid: string, itemid: FoodKey): Promise<boolean> {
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

export async function addAutoEat(userid: string, itemid: FoodKey): Promise<boolean> {
    const table_name = "rpg_auto_eat" as const satisfies SQLTable;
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

export async function removeAutoEat(userid: string, itemid: FoodKey): Promise<boolean> {
    const table_name = "rpg_auto_eat" as const satisfies SQLTable;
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
    const table_name = "rpg_auto_eat" as const satisfies SQLTable;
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
export async function setAutoEatOrder(userid: string, foodKeys: FoodKey[]): Promise<void> {
    const table_name = "rpg_auto_eat" as const satisfies SQLTable;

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
    const table_name = "rpg_partner" as const satisfies SQLTable;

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
    const table_name = "rpg_partner" as const satisfies SQLTable;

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
    const table_name = "rpg_intimacy" as const satisfies SQLTable;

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
    const table_name = "rpg_intimacy" as const satisfies SQLTable;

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
    const table_name = "rpg_intimacy" as const satisfies SQLTable;

    if (userA === userB) {
        throw new Error("Cannot add intimacy with self");
    };

    const [low, high] = orderPair(userA, userB);
    const client = await connectPool();

    await client.init(table_name);
    return await client.withTransaction(async () => {
        // 鎖定此配對，序列化同一配對的親密度增量，避免 RMW 競爭造成 lost update
        await client.query(
            "SELECT pg_advisory_xact_lock(hashtext($1)::int)",
            [`rpg_intimacy:${low}:${high}`],
        );

        const { rows } = await client.query<{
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
        const lvl = row ? Number(row.intimacy_lvl) : 0;
        const current_xp = row ? Number(row.intimacy_xp) : 0;

        const [min, maxInclusive] = random_intimacy_range;
        const randomXP = randint(min, maxInclusive);
        const xpToAdd = (
            base_intimacy_xp +
            randomXP +
            (intimacy_xp_boost_food * (Number(food_hunger) || 0)) +
            (intimacy_xp_boost_lvl * lvl)
        );

        let new_lvl = lvl;
        let new_xp = current_xp + xpToAdd;
        while (true) {
            const upgradeReq = get_upgrade_xp_amount(new_lvl);
            if (new_xp < upgradeReq) break;
            new_xp -= upgradeReq;
            new_lvl += 1;
        };

        await client.query(`
            INSERT INTO ${table_name} (user_id_low, user_id_high, intimacy_lvl, intimacy_xp)
            VALUES ($1::bigint, $2::bigint, $3::smallint, $4::integer)
            ON CONFLICT (user_id_low, user_id_high)
            DO UPDATE SET   intimacy_lvl = EXCLUDED.intimacy_lvl,
                            intimacy_xp  = EXCLUDED.intimacy_xp
        `, [low, high, new_lvl, new_xp],
        );

        return xpToAdd;
    });
};

export async function get_intimacies_with(
    userId: string,
    otherIds: string[],
): Promise<Map<string, Intimacy>> {
    const table_name = "rpg_intimacy" as const satisfies SQLTable;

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
    const table_name = "rpg_feed_settings" as const satisfies SQLTable;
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
    const { rows } = await pool.query<RPGFeedSettingsSQLRow>(command, params);
    return rows.map(r => r.target_id);
};

export async function set_feed_settings(
    userid: string,
    setting_type: FeedSettingType,
    target_ids: string[],
): Promise<void> {
    const table_name = "rpg_feed_settings" as const satisfies SQLTable;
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
    const table_name = "rpg_feed_settings" as const satisfies SQLTable;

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
    const table_name = "rpg_feed_settings" as const satisfies SQLTable;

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
    const table_name = "rpg_feed_settings" as const satisfies SQLTable;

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
