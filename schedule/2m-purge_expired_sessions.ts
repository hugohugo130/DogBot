import {
    purgeExpiredSessions,
} from "../utils/session_cleanup.ts";
import type DogClient from "../utils/customs/client.js";

async function execute(client: DogClient) {
    return purgeExpiredSessions(client);
};

export default {
    interval: "2m",
    enabled: true,
    execute,
};
