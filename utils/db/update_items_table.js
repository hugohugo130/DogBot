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
 * and the current item-id set (from the DB).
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
    const { name } = /** @type {import("../rpg.ts")} */
        (await importModules("../rpg.ts", true));

    const currentIds = Object.keys(name)
        .filter(e => !(e.includes("#"))); // 排除 tags

    const logger = get_logger({ name: "items" });
    startProgress("items");

    let insertedCount = 0;
    let deletedCount = 0;

    const table_name = /** @satisfies {import("./config.ts").SQLTable} */ ("items");
    const client = await connectPool();
    try {
        await client.init(table_name);

        const dbRows = /** @type { {item_id: string}[] }} */ (await client.get(["item_id"]));

        const dbIds = dbRows.map(row => String(row.item_id));

        // 來源與 DB 實際內容皆與已存指紋相符時跳過同步；
        if (await verify_fingerprint("update_items", compute_fingerprint(currentIds, dbIds))) {
            return;
        };

        const dbIdSet = new Set(dbIds);
        const currentIdSet = new Set(currentIds);

        const toInsert = currentIds.filter(id => !dbIdSet.has(id));
        const toDelete = dbIds.filter(id => !currentIdSet.has(id));

        if (toInsert.length > 0 || toDelete.length > 0) {
            await client.begin();
            try {
                if (toInsert.length > 0) {
                    /** @type {string[]} */
                    const flatParams = [];
                    const placeholders = toInsert.map((_, i) => {
                        flatParams.push(toInsert[i]);
                        return `($${i + 1})`;
                    }).join(', ');

                    await client.query(`
                        INSERT INTO ${table_name} (item_id)
                        VALUES ${placeholders}
                        ON CONFLICT (item_id) DO NOTHING`,
                        flatParams,
                    );

                    insertedCount = toInsert.length;
                };

                if (toDelete.length > 0) {
                    await client.query(`
                        DELETE FROM ${table_name}
                        WHERE item_id = ANY($1::text[])`,// 使用 ::text[] 來取得 text 類型的 item_id
                        [toDelete],
                    );

                    deletedCount = toDelete.length;
                };

                await client.commit();
            } catch (err) {
                await client.rollback();
                throw err;
            };
        };

        // 同步完成後才寫入指紋；失敗時不寫入，下次啟動會重新嘗試
        await commit_fingerprint("update_items", compute_fingerprint(currentIds, currentIds));
    } finally {
        client.release();
        finishProgress();
    };

    if (insertedCount > 0 || deletedCount > 0) {
        logger.info(`已更新 items 表：+${insertedCount} -${deletedCount}`);
    };
};
