import {
    saveAllSessions,
} from "../utils/session_persistence.ts";
import type DogClient from "../utils/customs/client.js";

async function execute(client: DogClient) {
    await saveAllSessions(client);
};

export default {
    interval: "2m",
    enabled: true,
    execute,
};
