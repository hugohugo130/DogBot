import {
    connectPool,
} from "./db.ts";
import {
    get_logger,
} from "../logger.js";
import {
    startProgress,
    finishProgress,
} from "../progress.ts";
import {
    importModules,
} from "../customs/custom_import.js";

/**
 * @param {boolean} [cache]
 * @returns {Promise<void>}
 */
export async function update_items(cache = true) {
    const logger = get_logger({ name: "items" });
    startProgress("items");

    let insertedCount = 0;
    let deletedCount = 0;

    const { name } = /** @type {import("../rpg.ts")} */ (await importModules("../rpg.ts", cache));

    const currentIds = Object.keys(name)
        .filter(e => !(e.includes("#"))); // 排除 tags

    const currentIdSet = new Set(currentIds);

    const client = await connectPool();
    try {
        await client.init("items");
        await client.begin();

        // 從資料庫抓取所有item_id
        const dbRows = /** @type { {item_id: string}[] }} */ (await client.get(["item_id"]));

        const dbIds = dbRows.map(row => String(row.item_id));
        const dbIdSet = new Set(dbIds);

        // 3. 需要 INSERT 的：目前有 & 資料庫沒有
        const toInsert = currentIds.filter(id => !dbIdSet.has(id));
        if (toInsert.length > 0) {
            // 動態生成占位符
            /** @type {string[]} */
            const flatParams = [];
            const placeholders = toInsert.map((_, i) => {
                flatParams.push(toInsert[i]);
                return `($${i + 1})`;
            }).join(', ');

            const command = `INSERT INTO items (item_id) VALUES ${placeholders} ON CONFLICT (item_id) DO NOTHING`;
            await client.query(
                command,
                flatParams,
            );
            insertedCount = toInsert.length;
        };

        // 4. 需要 DELETE 的：資料庫有 & 目前沒有
        const toDelete = dbIds.filter(id => !currentIdSet.has(id));
        if (toDelete.length > 0) {
            const command = 'DELETE FROM items WHERE item_id = ANY($1::text[])'; // 使用 ::text[] 來取得 text 類型的 item_id
            await client.query(
                command,
                [toDelete],
            );
            deletedCount = toDelete.length;
        };

        await client.commit();
    } catch (err) {
        await client.rollback();
        throw err;
    } finally {
        client.release();
        finishProgress();
    };

    if (insertedCount > 0 || deletedCount > 0) {
        logger.info(`已更新 items 表：+${insertedCount} -${deletedCount}`);
    };
};
