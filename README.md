# My Notes

An offline Android notebook for rich-text notes, checklists, and attachments.

![My Notes preview](screenshots/covers/thumbnail.png)

[Download the Android APK](https://github.com/UranikSejdiu/my-notes/releases/latest) · [Light screenshots](screenshots/light) · [Dark screenshots](screenshots/dark)

Display name: My Notes. Editable vector branding and launcher, adaptive, themed,
and splash PNGs live in `assets/branding`. Regenerate with `npm run branding:export`.
The existing `com.uranik.notes` package, database, backup format, deep links,
`notes-v` release tags and `Notes-<version>.apk` updater filenames stay compatible.

Independent Expo app. Android package: `com.uranik.notes`.
Database: `notes_data`. Deep link scheme: `uraniknotes`.
No Hub runtime imports or workspace dependencies. Use Node 24.

## Notes interface

The phone library uses rounded cards, a search field, All notes / Notes /
Checklists filters, and a floating create button. Notes and Archive remain in
the bottom navigation, alongside Settings. The view button controls grid/list
layout and sorting. Settings includes theme, backup import/export, recovery,
updates, and the developer's GitHub link.
Settings returns to the originating library view with the back arrow.

Text notes and checklists open in full-screen editors. Save remains explicit;
leaving with unsaved changes offers Save, Discard changes, or Cancel. Archived notes
remain read-only until restored. The light and dark themes use neutral colors.
The bottom attachment menu supports images, camera photos, voice recordings,
and files. New photos are downscaled to 2048 px on the long edge and stored as
JPEG; earlier attachments are kept as they are. Formatting tools show their selected state and provide light haptic
feedback where supported.

## Develop and verify

```sh
npm ci
npm run validate
npm run bundle:check
npm start
```

## Transfer existing records

Keep Personal Hub installed. Save its JSON backup to a folder. In this app,
choose Settings → Backup & restore → Import, select that file, review counts,
and confirm. The same Hub file can be used for all three standalone apps.
Only this app's tables are copied, preserving IDs, timestamps, ordering, and
relationships. Import replaces current records after saving a recovery copy;
it does not merge later edits or sync with Hub.

Check all records and tap Export to save a new backup before
uninstalling Hub. Hub is retired and is not needed after transfer. Android does not automatically move private data between
packages.

Exports use `uranik-notes.backup` version 2 and include this app's records and
attachments. Standalone backup versions 1 and 2 are accepted. Other standalone
apps' backups are rejected. Applicable Hub backup
versions 1–7 are accepted. Tasks requires task tables, normally version 5+.
Standalone exports include theme and applicable Notes display preferences.
Legacy vibration preferences are ignored; editor tools provide their own light
feedback.

A backup file can be at most 50 MB. Settings shows the estimated size of the
next export and warns above 40 MB; adding an attachment warns when it brings the
backup close to or over the limit. Remove or replace large attachments to bring
an oversized backup back under it.
Older backups leave missing preferences unchanged. Preference write failures
are reported separately from a committed record import. Permission grants
must be configured separately for the new package. The standalone Tasks app
retains native exact-alarm support; test reminders on a sleeping phone.

## Build and release

Restore the existing Hub signing key into ignored `credentials/` files:
`release-keystore.jks` and `keystore.properties` with `STORE_PASSWORD`,
`KEY_ALIAS`, and `KEY_PASSWORD`. Run `npm run build:apk` to produce
`build/Notes-<version>.apk`. Release builds require these credentials.
Never change the signing key after distributing the first release.

For signed builds and releases, see [the release guide](.github/RELEASING.md).

Increment package.json, package-lock.json, app.json version, and versionCode
together. The updater checks only this app's tags and exact APK filename in
`UranikSejdiu/my-notes`, at startup and on demand from Settings.

Android 7+ is supported; compile/target SDK is Android 17 (37). Automated tests
exercise migration, export round trips, recovery, disk/SQL failures, release
identity, and updater isolation. Actual installation, permissions, and transfer
must also be tested on a phone before removing Hub.

Original source follows the included PolyForm Noncommercial license.


