import {
    Events,
} from "discord.js";

import {
    wrong_job_embed,
    get_name_of_id,
    bake,
    smeltable_recipe,
    cook,
    recipes,
} from "../utils/rpg.ts";
import {
    load_inventory,
    load_rpg_data,
} from "../utils/db/rpg.ts";
import {
    loadData,
} from "../utils/file.js";
import DogClient from "../utils/customs/client.js";

const smeltable_items = smeltable_recipe.reduce((acc, item) => {
    const key = item.input.item;

    acc[key] = {
        I_amount: item.input.amount,
        O_item_id: item.output,
        O_amount: item.amount
    };

    return acc;
},
    /** @type {Record<string, {I_amount: number, O_item_id: string, O_amount: number}>} */
    ({})
);

const cookable_items = cook.reduce((acc, item) => {
    const key = item.output;

    acc[key] = {
        input: item.input,
        input_items: item.input.map(data => data.name),
        output_amount: item.amount
    };

    return acc;
},
    /** @type {Record<string, {input: {name: string, amount: number}[], input_items: string[], output_amount: number}>} */
    ({})
);

export const name = Events.InteractionCreate;

/**
 * @param {DogClient} client
 * @param {import("discord.js").Interaction} interaction
 * @returns {Promise<void>}
 */
export async function execute(client, interaction) {
    if (!interaction.isAutocomplete()) return;

    const { options, guild, user } = interaction;

    const userid = user.id;
    const focusedValue = options.getFocused();

    switch (interaction.commandName) {
        case "play": {
            // const choices = await searchVideos(focusedValue);
            // try {
            //     await interaction.respond(choices);
            // } catch (err) {
            //     if (err.toString().toLowerCase().includes("unknown interaction")) return;
            //     logger.error(err);
            // };
            break;
        }
        case "bake": {
            const rpg_data = await load_rpg_data(userid);

            const [wrong_job, _] = await wrong_job_embed(rpg_data, "/bake", userid, interaction, client);
            if (wrong_job) return await interaction.respond([
                { name: wrong_job.data.title ?? "", value: "nothing" }
            ]);

            const inventory = await load_inventory(userid);

            const choices = inventory.keys().toArray()
                .filter(item => item in bake
                    && (
                        item.startsWith(focusedValue)
                        || get_name_of_id(item).startsWith(focusedValue)
                    )
                )
                .slice(0, 25)
                .map(item => {
                    const name = get_name_of_id(item);
                    const remain_amount = /** @type {number} */ (inventory.get(item));
                    return ({
                        name: `${name} (持有數量: ${remain_amount})`,
                        value: item,
                    });
                });

            await interaction.respond(choices);

            break;
        }
        case "smelt": {
            const rpg_data = await load_rpg_data(userid);

            const [wrong_job, _] = await wrong_job_embed(rpg_data, "/smelt", userid, interaction, client);
            if (wrong_job) return await interaction.respond([
                { name: wrong_job.data.title ?? "", value: "nothing" }
            ]);

            const inventory = await load_inventory(userid);

            const choices = inventory.keys().toArray()
                .filter(item => item in smeltable_items
                    && (
                        item.startsWith(focusedValue)
                        || get_name_of_id(item).startsWith(focusedValue)
                    )
                )
                .slice(0, 25)
                .map(item => {
                    const smelt_data = smeltable_items[item];

                    const I_item_id = item;
                    const { I_amount, O_item_id, O_amount } = smelt_data;

                    return {
                        name: `${get_name_of_id(I_item_id)} x${I_amount} => ${get_name_of_id(O_item_id)} x${O_amount}`,
                        value: item,
                    };
                });

            await interaction.respond(choices);

            break;
        }
        case "cook": {
            const rpg_data = await load_rpg_data(userid);

            const [wrong_job, _] = await wrong_job_embed(rpg_data, "/cook", userid, interaction, client);
            if (wrong_job) return await interaction.respond([
                { name: wrong_job.data.title ?? "", value: "nothing" },
            ]);

            const inventory = await load_inventory(userid);

            const choices = Object.entries(cookable_items)
                .filter(([output, data]) => {
                    const itemsInInventory = inventory.keys().toArray();
                    const requiredItems = data.input.map(data => data.name);
                    const hasAllRequiredItems = requiredItems.every(item => /** @type {string[]} */(itemsInInventory).includes(item));
                    return hasAllRequiredItems && (output.startsWith(focusedValue) || get_name_of_id(output).startsWith(focusedValue));
                })
                .slice(0, 25)
                .map(([output, _]) => {
                    return {
                        name: get_name_of_id(output),
                        value: output,
                    };
                });

            await interaction.respond(
                choices.length
                    ? choices
                    : [
                        {
                            name: "你的背包裡沒有可以烹飪的食材ㄟ",
                            value: "nothing",
                        }
                    ]
            );

            break;
        }
        case "make": {
            await interaction.respond(
                Object.entries(recipes)
                    .map(([item_id, recipe]) => {
                        const recipe_str = recipe.input.map(input => `${get_name_of_id(input.item) || input.item}x${input.amount}`
                        ).join("、");

                        const name = recipe.amount !== 1
                            ? `${get_name_of_id(item_id)}x${recipe.amount} (${recipe_str})`
                            : `${get_name_of_id(item_id)} (${recipe_str})`;

                        return {
                            name,
                            value: item_id,
                        };
                    })
                    .filter(({ name, value }) => {
                        return (
                            name.startsWith(focusedValue)
                            || value.startsWith(focusedValue)
                        );
                    })
                    .slice(0, 25)

            );

            break;
        }
        case "auto-react": {
            if (!guild) return;
            const guildData = await loadData(guild.id);

            const choices = guildData.autoReact.reactions
                .filter(r => r.includes(focusedValue))
                .slice(0, 25) // Discord 上限 25 個
                .map(r => ({ name: r, value: r }));

            await interaction.respond(choices);
            break;
        }
    };
};
