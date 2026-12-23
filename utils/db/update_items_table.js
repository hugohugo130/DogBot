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
import {
    generateSHA256,
} from "../random.js";
import {
    verify_fingerprint,
    commit_fingerprint,
} from "../fingerprint.ts";

/**
 * Compute a fingerprint over the desired item-id set (from source code)
 * and the current item-id set (from the DB). Both must match the stored
 * fingerprint for the sync to be skipped.
 * @param {string[]} sourceIds
 * @param {string[]} dbIds
 * @returns {string}
 */
function compute_fingerprint(sourceIds, dbIds) {
    const source = [...new Set(sourceIds)].sort().join(",");
    const db = [...new Set(dbIds)].sort().join(",");

    return generateSHA256(`source:${source}\ndb:${db}`);
};

/**
 * @returns {Promise<void>}
 */
export async function update_items() {
    const logger = get_logger({ name: "items" });
    startProgress("items");

    let insertedCount = 0;
    let deletedCount = 0;

    const { name } = /** @type {import("../rpg.ts")} */
        (await importModules("../rpg.ts", false));

    const currentIds = Object.keys(name)
        .filter(e => !(e.includes("#"))); // 排除 tags

    const currentIdSet = new Set(currentIds);

    const client = await connectPool();
    try {
        await client.init("items");

        // 從資料庫抓取所有item_id，用於指紋驗證
        const dbRows = /** @type { {item_id: string}[] }} */ (await client.get(["item_id"]));

        const dbIds = dbRows.map(row => String(row.item_id));

        if (await verify_fingerprint("update_items", compute_fingerprint(currentIds, dbIds))) {
            return;
        };

        await client.begin();
        try {
            // 3. 需要 INSERT 的：目前有 & 資料庫沒有
            const toInsert = currentIds.filter(id => !new Set(dbIds).has(id));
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
        };

        // 同步成功後，DB 應與來源集合一致；以此狀態計算指紋供下次驗證
        await commit_fingerprint("update_items", compute_fingerprint(currentIds, currentIds));
    } finally {
        client.release();
        finishProgress();
    };

    if (insertedCount > 0 || deletedCount > 0) {
        logger.info(`已更新 items 表：+${insertedCount} -${deletedCount}`);
    };
};
