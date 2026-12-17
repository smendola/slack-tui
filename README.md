<!-- OC:x13-cachy:sal:ses_df1a0a3d0ffezEfNl4eWrA0klm Edited -->
# slack-tui

A Slack chat client for your terminal, written in TypeScript with
[Bun](https://bun.sh) and [OpenTUI](https://github.com/anomalyco/opentui).

Browse channels and DMs, receive live updates, send messages as yourself, and paste images with captions.
The interface includes user avatars, a draggable pane split, and an expandable
multiline composer.
Threads open alongside the channel, with live replies and independent drafts.

## Privacy

**slack-tui does not collect data for its developer or phone home to a
developer-operated service.** It has no analytics, telemetry, advertising, or
automatic crash reporting. Your credentials, messages, files, and usage activity
are not sent to the project's maintainer.

The app runs on your machine and processes Slack data locally to provide its chat
features. It connects directly to Slack to authenticate, receive messages and
workspace information, and perform actions such as sending messages, uploading
files, adding reactions, and marking conversations read. Slack's own policies and
your workspace's settings govern data held by Slack.

### Network connections

- **Slack:** API requests, live events, authentication, and file transfers.
- **Images:** displaying avatars and message images can automatically download
  them from URLs supplied in Slack content, including third-party image hosts
  and CDNs. These hosts receive normal connection information, such as your IP
  address and the requested URL. Slack authorization headers are not sent to
  external image hosts.
- **Installation:** the installer downloads releases from GitHub. Installing
  from source also downloads dependencies from package registries.
- **Links:** opening a link in your browser connects to the destination website.

### Local storage and your controls

Credentials, preferences, and connection metadata (such as workspace, user, and
last-opened conversation identifiers) are stored locally under
`~/.config/slack-tui`, or `$XDG_CONFIG_HOME/slack-tui` if configured. Credentials
are stored as plaintext with owner-only file permissions; the app does not
encrypt them. The app-configuration token used during setup is not saved.

Messages, unsent drafts, and downloaded image previews are held in memory rather
than saved as a persistent message archive. Clipboard features access your
clipboard when you paste or copy content.

To remove the app's saved local data, close it and delete its configuration
directory. Revoke its authorization in Slack to invalidate access, and remove
the workspace app if it is no longer needed. Deleting local data does not delete
messages or files already sent to Slack. Profile photos can be disabled in
settings; this does not disable message-image downloads.

For privacy questions, use the
[project's GitHub issues](https://github.com/smendola/slack-tui/issues).
Issues are public: do not include tokens, private messages, or other sensitive data.

## Getting started

On Linux (glibc) or macOS, Intel x64 or ARM64, install the latest GitHub Release:

```sh
curl -fsSL https://raw.githubusercontent.com/smendola/slack-tui/main/install.sh | sh
```

Prefer to read the installer first? Download, inspect, then run that same file:

```sh
curl -fsSL https://raw.githubusercontent.com/smendola/slack-tui/main/install.sh -o install.sh
less install.sh
sh install.sh
```

Run **`slack-tui`** (or `~/.local/bin/slack-tui` if needed). On first launch it
opens the workspace setup wizard described below, then starts chat. For an offline
preview instead, run **`slack-tui --demo`**.

The installer checks the archive against the release's SHA-256 checksum, stores
the app and its bundled runtime in `~/.local/lib/slack-tui`, and links the
launcher into `~/.local/bin`. It needs no sudo, shell profile changes, Bun install,
or Slack credentials. Rerun it to update. To uninstall, remove the launcher and
`~/.local/lib/slack-tui`; credentials and settings are stored separately.

To build and install your current checkout, run `./install.sh --local` from the
repository with Bun installed. It installs to the same location and includes
uncommitted source changes; no GitHub release is needed.

### Running from source

Install Bun, then:

```sh
git clone https://github.com/smendola/slack-tui.git
cd slack-tui
bun install
bun start
```

Try the offline demo:

```sh
bun run demo
```

The demo uses in-memory conversations and never calls Slack.

In the instructions below, installed users can substitute `slack-tui setup`
for `bun run setup` and `slack-tui` for `bun start`.

## Connect to Slack

Each workspace uses its own Slack app registration. The setup wizard creates
that app for you; your workspace may require administrator approval.
One wizard authorizes your Slack user and connects live events using an
app-level token.

Run setup on the same machine as your browser:

```sh
bun run setup
```

1. The wizard opens [Slack's app settings](https://api.slack.com/apps).
2. Below the app list, find **Your App Configuration Tokens**, click
   **Generate Token**, and select your workspace.
3. Copy the configuration **access token**—not the refresh token—and paste it
   into the terminal's masked prompt.
4. The wizard creates the app and opens Slack's authorization page. Approve
   the requested permissions.
5. Your user token is verified and saved to
   `~/.config/slack-tui/credentials.env`.
6. The wizard opens the new app's settings and asks for an app-level token.
   Under **Basic Information → App-Level Tokens**, generate a token with the
   **`connections:write`** scope.
7. Paste that `xapp-…` token into the wizard's masked prompt. Socket Mode and
   event subscriptions are already enabled; the wizard verifies the WebSocket
   connection and saves the token.
8. Start chatting:

   ```sh
   bun start
   ```

   The title shows **LIVE** once connected. New messages arrive automatically.

Setup uses OAuth with PKCE and a temporary localhost callback. The configuration
token is not saved. Credentials are written with owner-only permissions outside
the project directory. `XDG_CONFIG_HOME` overrides the default `~/.config` directory.
If Slack issues expiring credentials, the client saves and refreshes them automatically.
For `invalid_refresh_token`, close the local clients. Open your existing app's
**OAuth & Permissions → Redirect URLs** and find `http://localhost:PORT/oauth/callback`.
Run `bun run setup --reauth PORT` with that number, approve in the browser on
this machine, then run `bun start`. This keeps the saved Socket Mode token.

### Setup options and recovery

- **`bun run setup`** — complete setup, including live events. If user
  authorization is already saved but the app-level token is missing, it resumes
  the live-events step without creating another app.
- **`bun run setup --no-socket`** — skip Socket Mode setup. It can also be
  combined with `--new-app`. It does not remove an already-configured app-level token.
- **`bun run setup --socket`** — add or repair live events for the existing
  connection without creating an app.
- **`bun run setup --new-app`** — create and authorize another Slack app, including
  Socket Mode setup by default. Only the local connection switches; the existing
  app remains in your workspace.

User credentials are saved after successful authorization. If the live-events
step is interrupted, rerun `bun run setup` to finish it. If setup stops before
user authorization is saved, the wizard records the created app's ID. On a
retry with the same config directory and no saved connection, it shows the app
URL so you can finish installation manually instead of creating a duplicate.

### Manual setup

1. Open [Slack's app settings](https://api.slack.com/apps) and choose
   **Create New App → From a manifest**.
2. Select your workspace and paste the contents of `slack-app.yaml`.
3. Create the app, then select **OAuth & Permissions → Install to Workspace**.
4. Copy the **User OAuth Token** (`xoxp-…`), not a bot token.
5. Create `~/.config/slack-tui/credentials.env` (or
   `$XDG_CONFIG_HOME/slack-tui/credentials.env`) using `.env.example` as a template,
   replace the placeholder with your token, and restrict permissions with `chmod 600`.
6. Generate an app-level token with `connections:write` under **Basic Information
   → App-Level Tokens**, then run `bun run setup --socket` and paste it into the
   masked prompt. The manifest already enables Socket Mode and its event subscriptions.
7. Run `bun start` and check for **LIVE** in the title.

Existing project-local `.env` credentials migrate automatically on startup.
Only Slack credential entries are removed from the old file; unrelated settings
are preserved. The demo does not load or migrate credentials.

## Controls

Keyboard and mouse navigation are supported. Press **F1** for the in-app guide
to keybindings, mouse controls, and other features.

## Images and avatars

Focus the composer and press **Ctrl+V** to attach a clipboard image. Add an
optional caption, then press **Enter** to send both. One PNG, JPEG, WebP or GIF
up to 20 MiB can be attached at a time; pasting another image replaces it.
Text and image drafts are kept when switching conversations or when a send fails.

Clipboard access is local to the machine running slack-tui. It does not read
your laptop's clipboard when running over SSH. Terminal paste shortcuts such as
Ctrl+Shift+V generally deliver text rather than images.

Avatars appear beside message headers, with initials as a fallback. Image quality
depends on terminal graphics support; other terminals use a block-image fallback.
Images shared in messages appear beneath the text, including image previews
from bot attachments. Slack-hosted images require the `files:read` permission
included in the app manifest. Images that cannot be loaded remain labeled.

Standard emoji shortcodes such as `:smile:` and `:+1:` render as Unicode emoji,
including skin-tone modifiers. Reaction counts appear below messages.
Workspace-specific custom emoji retain their shortcode names. Emoji appearance
depends on your terminal's font.

## Settings

Press **F2** to open settings. Click **Show profile photos**, or press Space /
Enter, to switch between Yes and No. Changes apply and save immediately.
**Escape**, **F2**, or **Back to chat** returns to your conversation.

Photos default to Yes. Turning them off removes the avatar column, giving the
message text more room. Image attachments are unaffected.

Settings are stored as a small JSON file at
`~/.config/slack-tui/settings.json`, or
`$XDG_CONFIG_HOME/slack-tui/settings.json` when that variable is set.
They apply across workspaces and persist between runs.

## DM presence

Press **Ctrl+B** with the DM sidebar focused
to hide or show bot and app conversations. The filter also applies to DM search
and is remembered across restarts for each workspace and user.

The DM sidebar shows **●** in green for active users, **○** for away, and **·**
when presence is unknown. These reflect Slack's active/away status, including
manually setting yourself away.

Presence is checked at startup, when switching to DMs, and with **Ctrl+R**.
Checks run gradually in the background; they are snapshots, not live updates.
The existing `users:read` permission covers presence—no extra scopes are needed.

## Live messages (Socket Mode)

Slack pushes messages over a WebSocket—no polling, public server or tunnel.
Socket Mode is part of the standard setup above.

The title shows **LIVE** when connected. Messages, edits, deletions and reactions
update automatically; other conversations become bold on incoming messages.
Updates preserve drafts and scroll position, and wait to redraw while you select
text, edit a message, or use another screen. Visible messages at the bottom are
marked read. Socket Mode reconnects automatically and catches up the open
conversation's recent history. **Ctrl+R** is available for troubleshooting and
resyncing. Presence still uses explicit checks rather than a live subscription.

### Checking an existing app's configuration

If you are connecting an app that was not created from the current manifest,
check these settings:

1. Open [your Slack app settings](https://api.slack.com/apps) and select the
   **same app that issued your saved user token**.
2. Enable **Socket Mode**.
3. Under **Event Subscriptions**, enable events and add these under
   **Subscribe to events on behalf of users**:
   `message.channels`, `message.groups`, `message.im`, `message.mpim`,
   `reaction_added`, `reaction_removed`.
4. Add `reactions:read` under **OAuth & Permissions → User Token Scopes** if
   missing. Save and reinstall/reauthorize when Slack requests it; update your
   saved user token if it changes.
5. Under **Basic Information → App-Level Tokens**, generate a token with
   `connections:write`.
6. Run **`bun run setup --socket`** and paste the `xapp-…` token into its masked
   prompt. This adds `SLACK_APP_TOKEN` to the owner-only credentials file without
   creating another Slack app. Restart slack-tui.

## Unread status

Unread conversations appear in **bold**. Live messages update their indicators
immediately. Status is also checked in the background at startup, after connecting,
and with **Ctrl+R**, prioritizing the visible sidebar. Slack requires
per-conversation lookups, so a large workspace can take several minutes to check.
If Slack rate-limits the check, the status line reports it; use Ctrl+R to retry.

Opening or refreshing a conversation marks it read in Slack through the newest
loaded message. If that update fails, messages remain visible and the status line
explains the failure; Ctrl+R retries.

Read updates require `channels:write`, `groups:write`, `im:write`, and `mpim:write`
under **OAuth & Permissions → User Token Scopes**. The app manifest includes these.
For an existing installation, add the scopes and reinstall/reauthorize the app,
then update your saved credentials if Slack issues a new token. Until authorized,
unread styling clears locally for this session only.

Click the **smiley-plus icon** below a message to choose from its emoji palette, or click an existing reaction to toggle yours.
A check mark means you’ve reacted. Existing Slack installations need the `reactions:write`
user token scope and reauthorization to add or remove reactions.

## Current limitations

- **Recent channel history only:** loads up to 50 messages per conversation; opened threads fetch all reply pages.
- **Basic formatting:** resolves mentions, links and bot attachment details,
  but does not yet render styled Markdown.
- **Approximate active-only sidebar:** hides conversations Slack marks dormant
  and explicitly closed DMs. Ctrl+L reveals all loaded conversations. Activity
  metadata is loaded at startup; custom sections and muted preferences aren't synced.
- No message search or persistent message cache yet.

If a send reports an uncertain delivery, check Slack before retrying to avoid
posting a duplicate.

## Development

```sh
bun run check
bun test
```

To build the native release archive for your current platform, run
`sh scripts/build-release.sh`. The archive and checksum are written to `dist/`.
Pushing a `v*` version tag runs the native builds on GitHub Actions and publishes
all four archives and checksums together. The installer requires a published release.

## License

[MIT](LICENSE) © 2026 Salvatore Mendola.
