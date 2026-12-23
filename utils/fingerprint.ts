import {
    join,
} from "node:path";
import {
    rename,
    unlink,
} from "node:fs/promises";

import {
    readFile,
    writeFile,
} from "./file.js";
import {
    temp_folder,
} from "./config.ts";
import {
    get_logger,
} from "./logger.js";

const ALLOWED_FINGERPRINTS = [
    "auto_register",
    "update_items",
] as const;

type Fingerprint = typeof ALLOWED_FINGERPRINTS[number];

function assertFingerprints(name: string): asserts name is Fingerprint {
    if (!(ALLOWED_FINGERPRINTS as readonly string[]).includes(name)) {
        throw new Error(`fingerprint not allowed: ${name}`);
    };
};

/**
 * @param {string} name
 * @returns {string}
 */
function get_fingerprint_path(name: string): string {
    assertFingerprints(name);

    return join(temp_folder, "fingerprint", name);
};

/**
 * Verify a stored fingerprint against the supplied one.
 *
 * @returns  true only when the stored fingerprint matches;
 * false for missing, unreadable, or mismatched fingerprints
 */
export async function verify_fingerprint(name: string, fingerprint: string): Promise<boolean> {
    assertFingerprints(name);

    const path = get_fingerprint_path(name);
    try {
        const stored = String(await readFile(path, {
            encoding: "utf-8",
        })).trim();

        return stored === fingerprint;
    } catch {
        return false;
    };
};

/**
 * Store a fingerprint atomically: write to a temp sibling file, then rename.
 *
 * Failures are logged and swallowed so a failed commit does not crash the
 * caller; the next run will simply re-verify and re-execute.
 */
export async function commit_fingerprint(name: string, fingerprint: string): Promise<void> {
    assertFingerprints(name);

    const target_path = get_fingerprint_path(name);
    const temp_path = join(temp_folder, "fingerprint", `.${name}.tmp-${process.pid}-${Date.now()}`);

    try {
        await writeFile(temp_path, fingerprint);
        await rename(temp_path, target_path);
    } catch (err) {
        try {
            await unlink(temp_path);
        } catch {
            // ignore cleanup failure
        };

        const logger = get_logger();
        logger.error(`failed to commit fingerprint: ${name}`, err);
    };
};
