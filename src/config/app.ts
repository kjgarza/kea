/**
 * User-facing app metadata. To change the app name, edit `APP_NAME`.
 *
 * Technical identifiers (the `kea.` storage prefix, base path, manifest
 * `start_url`, URLs, package and repo names) are deliberately NOT derived from
 * it: changing them would lose saved progress or break installed apps.
 */
export const APP_NAME = "Kea";

/** Home-screen label (manifest `short_name`, Apple web app title). */
export const APP_SHORT_NAME = APP_NAME;

export const APP_DESCRIPTION =
  "Playful party card games — Charades, Trivia, Taboo, Just One, and Monikers";

/** The name as it appears in downloaded file names. */
export const APP_FILE_SLUG = APP_NAME.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-");
