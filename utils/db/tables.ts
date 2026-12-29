import {
    Pool,
} from "pg";
import {
    Collection,
} from "discord.js";

import type {
    JobNames,
    FightJobNames,
} from "../types.d.ts";
import {
    add_transaction,
    remove_whole_feed_setting,
} from "./rpg.ts";
import {
    get_id_of_name,
    get_name_of_id,
    type RPGPrivacy,
    type FoodKey,
    type ItemKey,
    type RPGCooldownKeys,
} from "../rpg.ts";
import {
    max_hunger,
    type ThirdPartyInfo,
    type DailyInfo,
    type MarryInfo,
} from "../config.ts";
import {
    getPool,
} from "./db.ts";
import {
    Mutex,
} from "./mutex.ts";
import {
    item_exists,
} from "../../cogs/rpg/msg_handler.js";
import {
    TABLES,
} from "./config.ts";

// #region [SQL returned data]

type BaseData = {
    user_id: string, // -> rpg_users
    // created_at: Date,
    // updated_at: Date,
};

export type ItemsSQLRow = {
    item_id: string,
    created_at: Date
};

export type RPGUsersSQLRow = (BaseData & {
    money: string,  // BIGINT 在 pg 中回傳為 string
    hunger: number, // 0~20
    daily: Date | null,
    daily_times: number,
    daily_msg: boolean,
    job: string | null,
    fightjob: string | null,
    badge: string | null,
    married: boolean,
    married_with: string | null,
    married_at: Date | null,
    third_party: boolean,
    third_party_with: string | null,
    third_party_at: Date | null,
    autoeat: boolean,
});

export type RPGUsers = Omit<RPGUsersSQLRow, "money"> & {
    money: number;
};

export type InventorySQLRow = (BaseData & {
    item_id: string,
    amount: string,
    // primary key: (user_id, item_id)
});

export type Inventory = Omit<InventorySQLRow, "amount"> & {
    amount: number,
};

export type RPGTransactionsSQLRow = ({
    // id: string,
    timestamp: Date,
    original_user: string,
    target_user: string,
    type: string,
    amount: string,
});

export type RPGCooldownsSQLRow = (BaseData & {
    cooldown_key: RPGCooldownKeys,
    last_run_at: Date,
    // primary key: (user_id, cooldown_key)
});

export type RPGUserCountsSQLRow = (BaseData & {
    count_key: string,
    count_value: number,
    // primary key: (user_id, count_key)
});

export type RPGUserPrivacySQLRow = (BaseData & {
    privacy_key: RPGPrivacy,
    // primary key: (user_id, privacy_key)
});

export type RPGAutoEatSQLRow = (BaseData & {
    position: number,
    item_id: FoodKey,
    // primary key: (user_id, position)
    // unique: (user_id, item_id)
});

export type RPGPartnerSQLRow = ({
    boss_id: string,
    member_id: string,
    last_fed_at: Date | null,
});

export type RPGFeedSettingsSQLRow = ({
    target_id: string;
});

// #endregion [SQL returned data]

function assertValidAmount(amount: number): asserts amount is number {
    if (!Number.isSafeInteger(amount) || amount <= 0) {
        throw new Error("Amount must be a positive safe integer");
    };
};

function assertValidAmountWithZero(amount: number): asserts amount is number {
    if (!Number.isSafeInteger(amount) || amount < 0) {
        throw new Error("Amount must be a non-negative safe integer");
    };
};

function assertValidHunger(hunger: number): asserts hunger is number {
    if (!Number.isInteger(hunger) || hunger < 0 || hunger > 20) {
        throw new Error("Hunger must be an integer between 0 and 20");
    };
};

function assertValidItemID(id: string): asserts id is ItemKey {
    const item_id = item_exists(id);
    if (!item_id) {
        throw new Error("unknown item id");
    };
};

function WithUserID<TBase extends Constructor>(Base: TBase) {
    return class extends Base {
        protected _userID: string | null = null;

        assertUserID(): asserts this is this & { _userID: string } {
            if (!this._userID) {
                throw new Error("User ID has not been set");
            };
        };

        setUserID(user_id: string) {
            this._userID = user_id;
        };

        getUserID(): string {
            this.assertUserID();
            return this._userID;
        };

        protected async poolWithUserID<T>(
            callback: (pool: Pool, userID: string) => PromiseLike<T>
        ): Promise<T> {
            const userID = this.getUserID();
            const pool = getPool();

            return await callback(pool, userID) as Awaited<ReturnType<typeof callback>>;
        };
    };
};

type RPGPartnerReturnCode =
    | 1;

interface RPGPartnerReturnSuccess {
    ok: true;
    code?: undefined;
    ps?: undefined;
};
interface RPGPartnerReturnFailed {
    ok: false;
    code: RPGPartnerReturnCode;
    ps: string;
};
interface PartnerMemberInfo {
    lastFedAt: Date | null;
};

type RPGPartnerReturn =
    | RPGPartnerReturnSuccess
    | RPGPartnerReturnFailed;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Constructor<T = object> = new (...args: any[]) => T;
export type RPGUserData = Omit<RPGUsers, "user_id">;
export type RPGInventoryData = { [item_id: string]: number };
export type RPGCooldownsData = { [item_id: string]: Date };
export type FeedSettingType = "can_feed" | "want_feed_by";

class EmptyBase { };
class CollectionBase extends Collection<ItemKey, number> { }

const CollectionWithUserID = WithUserID(CollectionBase);
const UserDataBase = WithUserID(EmptyBase);

export class RPGData extends UserDataBase {
    private _mutex = new Mutex();
    money: number = 1000;
    hunger: number = 20;
    daily: Date | null = null;
    daily_times: number = 0;
    daily_msg: boolean = false;
    job: JobNames | null = null;
    fightjob: FightJobNames | null = null;
    badge: string | null = null;

    married: boolean = false;
    married_with: string | null = null;
    married_at: Date | null = null;
    third_party: boolean = false;
    third_party_with: string | null = null;
    third_party_at: Date | null = null;
    autoeat: boolean = false;

    constructor(data?: Partial<RPGUserData> | null, userid?: string | null) {
        super();

        if (data) Object.assign(this, structuredClone(data));
        if (userid) this._userID = userid;
    };

    concat(new_data: Partial<RPGUserData> | RPGData): RPGData {
        const data = new_data instanceof RPGData ? new_data.toJSON() : new_data;

        return new RPGData({ ...this.toJSON(), ...data }, this._userID);
    };

    async add_money({ amount, original_user, target_user, type, record_transaction = true }: { amount: number; original_user: string; target_user: string; type: string; record_transaction?: boolean }): Promise<number> {
        assertValidAmount(amount);

        return await this._mutex.runExclusive(async () => {
            await this.poolWithUserID(async (pool, userID) => {
                const res = await pool.query<{ money: bigint }>(`
                    INSERT INTO rpg_users (user_id, money)
                    VALUES ($2::bigint, $1::bigint)
                    ON CONFLICT (user_id) DO UPDATE
                    SET money = rpg_users.money + EXCLUDED.money
                    RETURNING money
                `,
                    [amount, userID],
                );

                if (res.rowCount === 0) {
                    throw new Error("Failed to add money");
                };

                this.money = Number(res.rows[0].money);
            });

            if (record_transaction) {
                await add_transaction({
                    timestamp: Math.floor(Date.now() / 1000),
                    original_user,
                    target_user,
                    amount,
                    type
                });
            };

            return this.money;
        });
    };

    async remove_money({ amount, original_user, target_user, type, record_transaction = true }: { amount: number; original_user: string; target_user: string; type: string; record_transaction?: boolean }): Promise<number> {
        assertValidAmount(amount);

        return await this._mutex.runExclusive(async () => {
            await this.poolWithUserID(async (pool, userID) => {
                const res = await pool.query(`
                    UPDATE rpg_users
                    SET money = money - $1::bigint
                    WHERE user_id = $2::bigint
                        AND money >= $1::bigint
                    RETURNING money
                `,
                    [amount, userID],
                );

                if (res.rowCount === 0) {
                    throw new Error("Insufficient balance");
                };

                this.money = Number(res.rows[0].money);
            });

            if (record_transaction) {
                await add_transaction({
                    timestamp: Math.floor(Date.now() / 1000),
                    original_user,
                    target_user,
                    amount,
                    type
                });
            };

            return this.money;
        });
    };

    async set_money(money: number): Promise<void> {
        assertValidAmountWithZero(money);

        await this._mutex.runExclusive(async () => {
            await this.poolWithUserID(async (pool, userID) => {
                const res = await pool.query(`
                    INSERT INTO rpg_users (user_id, money)
                    VALUES ($2::bigint, $1::bigint)
                    ON CONFLICT (user_id) DO UPDATE
                    SET money = EXCLUDED.money
                    RETURNING money
                `,
                    [money, userID],
                );

                if (res.rowCount === 0) {
                    throw new Error("Failed to set money");
                };

                this.money = Number(res.rows[0].money);
            });
        });
    };

    getMarryInfo(): MarryInfo {
        if (this.married && this.married_with !== null && this.married_at !== null) {
            return {
                status: true,
                with: this.married_with,
                time: this.married_at.getTime(),
            };
        };

        // 資料不一致（例如 married=true 但 with/at 為 null）也視為未結婚
        return {
            status: false,
            with: null,
            time: null,
        };
    };

    async setMarryInfo(data: MarryInfo): Promise<void> {
        const { status: married, with: married_with, time: married_at_timestamp } = data;

        const married_at = married_at_timestamp ? new Date(married_at_timestamp) : null;
        await this._mutex.runExclusive(async () => {
            await this.poolWithUserID(async (pool, userID) => {
                await pool.query(`
                    UPDATE rpg_users
                    SET married = $1::boolean,
                        married_with = $2::bigint,
                        married_at = $3::timestamptz
                    WHERE user_id = $4::bigint
                `,
                    [married, married_with, married_at, userID],
                );
            });

            this.married = married;
            this.married_with = married_with;
            this.married_at = married_at;
        });
    };

    async resetMarryInfo(): Promise<void> {
        await this.setMarryInfo({
            status: false,
            with: null,
            time: null
        });
    };

    getDailyInfo(): DailyInfo {
        return {
            daily: this.daily,
            daily_times: this.daily_times,
            daily_msg: this.daily_msg,
        };
    };

    async setDailyInfo(data: DailyInfo): Promise<void> {
        const { daily, daily_times, daily_msg } = data;

        await this._mutex.runExclusive(async () => {
            await this.poolWithUserID(async (pool, userID) => {
                await pool.query(`
                    UPDATE rpg_users
                    SET daily = $1::timestamptz,
                            daily_times = $2::smallint,
                            daily_msg = $3::boolean
                    WHERE user_id = $4::bigint
                `,
                    [daily, daily_times, daily_msg, userID],
                );
            });

            this.daily = daily;
            this.daily_times = daily_times;
            this.daily_msg = daily_msg;
        });
    };

    async resetDailyInfo(): Promise<void> {
        await this.setDailyInfo({
            daily: null,
            daily_times: 0,
            daily_msg: false,
        });
    };

    getThirdPartyInfo(): ThirdPartyInfo {
        if (this.third_party && this.third_party_with !== null && this.third_party_at !== null) {
            return {
                status: true,
                with: this.third_party_with,
                time: this.third_party_at.getTime(),
            };
        };

        // 資料不一致（例如 third_party=true 但 with/at 為 null）也視為沒有小三
        return {
            status: false,
            with: null,
            time: null,
        };
    };

    async setThirdPartyInfo(data: ThirdPartyInfo): Promise<void> {
        const { status: third_party, with: third_party_with, time: third_party_at_timestamp } = data;

        const third_party_at = third_party_at_timestamp ? new Date(third_party_at_timestamp) : null;
        await this._mutex.runExclusive(async () => {
            await this.poolWithUserID(async (pool, userID) => {
                await pool.query(`
                    UPDATE rpg_users
                    SET third_party = $1::boolean,
                        third_party_with = $2::bigint,
                        third_party_at = $3::timestamptz
                    WHERE user_id = $4::bigint
                `,
                    [third_party, third_party_with, third_party_at, userID],
                );
            });

            this.third_party = third_party;
            this.third_party_with = third_party_with;
            this.third_party_at = third_party_at;
        });
    };

    async resetThirdPartyInfo(): Promise<void> {
        await this.setThirdPartyInfo({
            status: false,
            with: null,
            time: null
        });
    };

    async set_hunger(hunger: number): Promise<void> {
        assertValidHunger(hunger);

        await this._mutex.runExclusive(async () => {
            await this.poolWithUserID(async (pool, userID) => {
                await pool.query(`
                    UPDATE rpg_users
                    SET hunger = $1::smallint
                    WHERE user_id = $2::bigint
                `,
                    [hunger, userID],
                );
            });

            this.hunger = hunger;
        });
    };

    async add_hunger(amount: number): Promise<void> {
        await this.change_hunger(amount);
    };

    async subtract_hunger(amount: number): Promise<void> {
        await this.change_hunger(-amount);
    };

    private async change_hunger(delta: number): Promise<void> {
        await this._mutex.runExclusive(async () => {
            await this.poolWithUserID(async (pool, userID) => {
                const res = await pool.query<{ hunger: number }>(`
                    UPDATE rpg_users
                    SET hunger = LEAST(GREATEST(hunger::integer + $1::integer, 0), $2::integer)::smallint
                    WHERE user_id = $3::bigint
                    RETURNING hunger
                `,
                    [delta, max_hunger, userID],
                );

                if (res.rowCount && res.rows[0]) {
                    this.hunger = res.rows[0].hunger;
                } else {
                    this.hunger = Math.min(Math.max(this.hunger + delta, 0), max_hunger);
                };
            });
        });
    };

    async set_job(job: JobNames | null) {
        await this._mutex.runExclusive(async () => {
            await this.poolWithUserID(async (pool, userID) => {
                await pool.query(`
                    UPDATE rpg_users
                    SET job = $1::text
                    WHERE user_id = $2::bigint
                `,
                    [job, userID],
                );
            });

            this.job = job;
        });
    };

    async set_fightjob(fightjob: FightJobNames | null) {
        await this._mutex.runExclusive(async () => {
            await this.poolWithUserID(async (pool, userID) => {
                await pool.query(`
                    UPDATE rpg_users
                    SET fightjob = $1::text
                    WHERE user_id = $2::bigint
                `,
                    [fightjob, userID],
                );
            });

            this.fightjob = fightjob;
        });
    };

    async set_badge(badge: string | null) {
        await this._mutex.runExclusive(async () => {
            await this.poolWithUserID(async (pool, userID) => {
                await pool.query(`
                    UPDATE rpg_users
                    SET badge = $1::text
                    WHERE user_id = $2::bigint
                `,
                    [badge, userID],
                );
            });

            this.badge = badge;
        });
    };

    async set_autoeat(enabled: boolean) {
        await this._mutex.runExclusive(async () => {
            await this.poolWithUserID(async (pool, userID) => {
                await pool.query(`
                    UPDATE rpg_users
                    SET autoeat = $1::boolean
                    WHERE user_id = $2::bigint
                `,
                    [enabled, userID],
                );
            });

            this.autoeat = enabled;
        });
    };

    toJSON(): RPGUserData {
        return {
            money: this.money,
            hunger: this.hunger,
            daily: this.daily,
            daily_times: this.daily_times,
            daily_msg: this.daily_msg,
            job: this.job,
            fightjob: this.fightjob,
            badge: this.badge,
            married: this.married,
            married_with: this.married_with,
            married_at: this.married_at,
            third_party: this.third_party,
            third_party_with: this.third_party_with,
            third_party_at: this.third_party_at,
            autoeat: this.autoeat,
        };
    };
};

export class RPGInventory extends CollectionWithUserID {
    private _mutex = new Mutex();

    constructor(data?: RPGInventoryData | RPGInventory | null, userid?: string) {
        super();

        if (data) {
            const _data = data instanceof RPGInventory
                ? data
                : Object.entries(data) as [ItemKey, number][];

            for (const [key, value] of _data) {
                this.#set_item(key, value);
            };
        };
        if (userid) {
            this.setUserID(userid);
        };
    };

    #set_item(key: ItemKey, value: number) {
        if (!key || !value || !item_exists(key)) return;
        assertValidAmount(value);
        this.set(key, value);
    }

    async add_item(item: ItemKey, amount: number) {
        assertValidAmount(amount);
        assertValidItemID(item);

        return await this._mutex.runExclusive(async () => {
            const result = await this.poolWithUserID(async (pool, userID) => {
                const res = await pool.query(`
                    WITH ensure_user AS (
                        INSERT INTO rpg_users (user_id)
                        VALUES ($1::bigint)
                        ON CONFLICT (user_id) DO NOTHING
                    )
                    INSERT INTO inventory (user_id, item_id, amount)
                    VALUES ($1::bigint, $2::text, $3::bigint)
                    ON CONFLICT (user_id, item_id)
                        DO UPDATE SET amount = inventory.amount + EXCLUDED.amount
                    RETURNING amount
                `,
                    [userID, item, amount],
                );
                return res.rows[0].amount;
            });

            this.set(item, result);
            return result;
        });
    };

    async subtract_item(item: ItemKey, amount: number) {
        assertValidAmount(amount);

        assertValidItemID(item);
        const item_id = get_id_of_name(item);

        return await this._mutex.runExclusive(async () => {
            const result = await this.poolWithUserID(async (pool, userID) => {
                const res = await pool.query(`
                    UPDATE inventory
                    SET amount = amount - $3
                    WHERE user_id = $1::bigint
                        AND item_id = $2::text
                        AND amount >= $3
                    RETURNING amount
                `,
                    [userID, item_id, amount],
                );

                if (res.rowCount === 0) {
                    throw new Error("Not enough item");
                };

                return res.rows[0].amount;
            });

            this.set(item_id, result);
            return result;
        });
    };

    async add_random_item({ item, amount }: { item: ItemKey, amount: number }) {
        await this.add_item(item, amount);
        return get_name_of_id(item);
    };

    async delete_item(item: ItemKey) {
        assertValidItemID(item);
        const item_id = get_id_of_name(item);

        await this._mutex.runExclusive(async () => {
            await this.poolWithUserID(async (pool, userID) => {
                await pool.query(`
                    DELETE FROM inventory
                    WHERE user_id = $1::bigint
                        AND item_id = $2::text
                `,
                    [userID, item_id],
                );
            });

            this.delete(item_id);
        });
    };

    async set_item(item: ItemKey, amount: number) {
        assertValidAmount(amount);
        assertValidItemID(item);

        return await this._mutex.runExclusive(async () => {
            const result = await this.poolWithUserID(async (pool, userID) => {
                const res = await pool.query(`
                    WITH ensure_user AS (
                        INSERT INTO rpg_users (user_id)
                        VALUES ($1::bigint)
                        ON CONFLICT (user_id) DO NOTHING
                    )
                    INSERT INTO inventory (user_id, item_id, amount)
                    VALUES ($1::bigint, $2::text, $3)
                    ON CONFLICT (user_id, item_id)
                    DO UPDATE SET amount = EXCLUDED.amount
                    RETURNING amount
                `,
                    [userID, item, amount],
                );

                return res.rows[0].amount;
            });

            this.set(item, result);
            return result;
        });
    };

    isEmpty(): boolean {
        return !this.size;
    };

    toObject(): Record<ItemKey, number> {
        return Object.fromEntries(
            this
                .entries()
                .filter(([_, amount]) => !!amount),
        ) as Record<ItemKey, number>;
    };
};

export class RPGPartner {
    readonly #userId: string;
    #bossOf: Map<string, string> = new Map();          // memberId -> bossId
    #membersOf: Map<string, Set<string>> = new Map();  // bossId -> Set<memberId>
    #memberInfo: Map<string, PartnerMemberInfo> = new Map();
    #tableID = "rpg_partner" as const satisfies typeof TABLES[number];

    constructor(
        userId: string,
        rows?: readonly RPGPartnerSQLRow[] | null,
    ) {
        this.#userId = userId;
        if (!rows) return;
        for (const row of rows) {
            const { boss_id, member_id, last_fed_at } = row;
            this.#link(boss_id, member_id);
            this.#memberInfo.set(member_id, {
                lastFedAt: last_fed_at,
            });
        };
    };

    #link(bossId: string, memberId: string) {
        this.#bossOf.set(memberId, bossId);

        let set = this.#membersOf.get(bossId);
        if (!set) {
            set = new Set();
            this.#membersOf.set(bossId, set);
        };
        set.add(memberId);
    };

    #unlink(bossId: string, memberId: string) {
        this.#bossOf.delete(memberId);

        const set = this.#membersOf.get(bossId);
        if (!set) return;

        set.delete(memberId);
        if (set.size === 0) this.#membersOf.delete(bossId);
    };

    getMemberInfo(memberId: string): PartnerMemberInfo | null {
        return this.#memberInfo.get(memberId) ?? null;
    };

    /** 邀請某人成為夥伴 */
    async addPartner(memberId: string): Promise<RPGPartnerReturn> {
        const bossId = this.#userId;

        // 1. 不能聘請自己
        if (bossId === memberId) throw new Error("不能成為自己的夥伴");

        // 2. 對方已經有老闆？
        const currentBossId = this.#bossOf.get(memberId);
        if (currentBossId) {
            return {
                ok: false,
                code: 1,
                ps: currentBossId,
            };
        };

        const pool = getPool();

        // 3. 保存到資料庫（先確保雙方都有 rpg_users 記錄，避免 FK 失敗）
        await pool.query(`
            INSERT INTO rpg_users (user_id)
            VALUES ($1::bigint), ($2::bigint)
            ON CONFLICT (user_id) DO NOTHING
        `, [bossId, memberId],
        );

        await pool.query(`
            INSERT INTO ${this.#tableID} (boss_id, member_id)
            VALUES ($1::bigint, $2::bigint)
        `, [bossId, memberId],
        );

        // 4. 建立關係
        this.#link(bossId, memberId);
        this.#memberInfo.set(memberId, {
            lastFedAt: null,
        });

        return { ok: true };
    };

    /** 解除夥伴關係（老闆和員工都能解除） */
    async removePartner(bossId: string, memberId: string) {
        if (this.#bossOf.get(memberId) !== bossId) {
            throw new Error(`member ${memberId} is not owned by boss ${bossId}`);
        };

        // 1. 保存到資料庫
        const pool = getPool();
        await pool.query(`
            DELETE FROM ${this.#tableID}
            WHERE boss_id = $1::bigint
                AND member_id = $2::bigint
            `,
            [bossId, memberId],
        );

        // 2. 解除關係
        this.#unlink(bossId, memberId);

        // 3. 移除 memberInfo
        this.#memberInfo.delete(memberId);

        // 4. 解除 autoeat 餵食關係
        await remove_whole_feed_setting(bossId, memberId);
    };

    hasRelationship(userId: string): boolean {
        return !!(
            this.getBoss() === userId ||
            this.getMembers().includes(userId)
        );
    };

    /** 查詢：這個人的老闆是誰 */
    getBoss() {
        return this.#bossOf.get(this.#userId) ?? null;
    };

    /** 查詢：這個老闆底下的所有夥伴 */
    getMembers() {
        return [...(this.#membersOf.get(this.#userId) ?? [])];
    };
};
