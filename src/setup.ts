// Agent sessions: OC:x13-cachy:sal:ses_df1a0a3d0ffezEfNl4eWrA0klm Edited
// Agent sessions: OC:x13-cachy:sal:ses_df1c1ceedffe0p5mflr3l2vNvR Edited
import { spawn } from "node:child_process";
import { setupCommand, startCommand } from "./commands";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { configDirectory, credentialsPath } from "./config-paths";
import { loadCredentials } from "./credentials";
import { authorizationURL, createPKCE, exchangeUserToken, isAppToken, saveUserToken, slackRequest, startCallback, type App, type Credentials, type Manifest } from "./oauth";
import { verifySocketConnection } from "./live";
import { setupAction, setupManifest, setupOptions } from "./setup-options";

const root = new URL("../", import.meta.url);
const pendingPath = join(configDirectory, "pending-app");

async function pendingApp() {
  try { return (await readFile(pendingPath, "utf8")).trim(); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

function openBrowser(url: string) {
  const command = process.platform === "darwin" ? "open" : "xdg-open";
  const binary = Bun.which(command);
  if (!binary) return;
  const child = spawn(binary, [url], { stdio: "ignore" });
  child.on("error", () => {});
  child.unref();
}

function readSecret(signal: AbortSignal, label = "Configuration access token"): Promise<string> {
  if (signal.aborted) throw new Error("Setup cancelled or timed out.");
  if (!process.stdin.isTTY) throw new Error("Run setup in an interactive terminal to paste the token.");
  process.stdout.write(`${label} (masked): `);
  return new Promise((resolve, reject) => {
    let input = "";
    const previousRaw = process.stdin.isRaw;
    const cleanup = () => {
      process.stdin.off("data", onData);
      signal.removeEventListener("abort", onAbort);
      process.stdin.setRawMode(previousRaw);
      process.stdin.pause();
      process.stdout.write("\n");
    };
    const onAbort = () => { cleanup(); reject(new Error("Setup cancelled.")); };
    const onData = (data: Buffer) => {
      // Strip bracketed-paste delimiters; do not echo secrets.
      for (const char of data.toString().replace(/\x1b\[(?:200|201)~/g, "")) {
        if (char === "\x03") { onAbort(); return; }
        if (char === "\r" || char === "\n") { cleanup(); resolve(input.trim()); return; }
        if (char === "\x7f" || char === "\b") {
          if (input.length) {
            input = input.slice(0, -1);
            process.stdout.write("\b \b");
          }
        } else if (char >= " " && char <= "~") {
          input += char;
          process.stdout.write("*");
        }
      }
    };
    signal.addEventListener("abort", onAbort, { once: true });
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on("data", onData);
  });
}

function waitFor<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error("Setup cancelled or timed out."));
    if (signal.aborted) { abort(); return; }
    signal.addEventListener("abort", abort, { once: true });
    promise.then(
      value => { signal.removeEventListener("abort", abort); resolve(value); },
      error => { signal.removeEventListener("abort", abort); reject(error); },
    );
  });
}

async function setupSocket(credentials: Credentials, signal: AbortSignal, configured = false) {
  const appUrl = credentials.appId ? `https://api.slack.com/apps/${credentials.appId}/general` : "https://api.slack.com/apps";
  if (!configured) {
    console.log("Enable live events for the SAME Slack app that issued your saved user token:");
    console.log(`${appUrl} → Socket Mode → Enable Socket Mode.`);
    if (credentials.clientId) console.log(`Its Client ID is ${credentials.clientId}.`);
    console.log("Event Subscriptions → Enable Events → Subscribe to events on behalf of users:");
    console.log("  message.channels, message.groups, message.im, message.mpim, reaction_added, reaction_removed");
    console.log("OAuth & Permissions → User Token Scopes: add reactions:read if it is missing.");
    console.log("Save changes and reinstall/reauthorize if Slack asks.");
  } else {
    console.log("\nNext: connect live events. Socket Mode and event subscriptions are already enabled.");
  }
  console.log(`Open ${appUrl}`);
  console.log("Basic Information → App-Level Tokens → Generate Token and Scopes.");
  console.log("Name it slack-tui-live, add connections:write, and generate the token.");
  openBrowser(appUrl);
  const appToken = await readSecret(signal, "App-level token (xapp-)");
  if (!isAppToken(appToken)) throw new Error("Expected an xapp- app-level token.");
  console.log("Verifying the live WebSocket connection…");
  await verifySocketConnection(appToken, signal, credentials.appId);
  // Re-read so a concurrent user-token refresh is not overwritten by stale credentials.
  const latest = await loadCredentials({ ignoreInvalidAppToken: true });
  if (!latest || latest.clientId !== credentials.clientId || latest.appId !== credentials.appId) {
    throw new Error(`The saved Slack connection changed during setup. Run ${setupCommand} --socket again.`);
  }
  await saveUserToken(credentialsPath, latest.token, { ...latest, appToken });
  console.log(`Live connection verified. Saved app-level token to ${credentialsPath} (owner-only permissions).`);
}

export async function setup(args: string[]) {
  const options = setupOptions(args);
  if (options.help) {
    console.log(`${setupCommand} [--new-app] [--no-socket]
${setupCommand} --socket
${setupCommand} --reauth PORT

Default: use the saved connection or create an app on first setup.
If user authorization is saved but Socket Mode is missing, setup resumes the live-events step.
Creating an app requires a Slack app configuration access token and a browser on this machine.

--reauth PORT: sign in again using the existing app's localhost port from OAuth & Permissions → Redirect URLs.
--new-app: create another Slack app and switch the local connection to it. Any existing Slack app remains in the workspace.
--no-socket: skip Socket Mode setup; does not remove an existing app-level token.
--socket: add or repair Socket Mode for the existing connection without creating an app.`);
    return;
  }
  const existing = options.newApp ? undefined : await loadCredentials({ ignoreInvalidAppToken: options.socket });
  const action = setupAction(options, existing);
  if (action === "ready") {
    console.log(`Slack is already configured. Run ${startCommand}, ${setupCommand} --socket to repair live events, or ${setupCommand} --new-app to create another app.`);
    return;
  }
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15 * 60_000)]);
  let callback: ReturnType<typeof startCallback> | undefined;
  let app: App | undefined;
  let saved = false;
  try {
    if (action === "socket") {
      await setupSocket(existing!, signal);
      console.log(`Setup complete. Run ${startCommand} and look for LIVE in the title.`);
      return;
    }
    const manifest = setupManifest(Bun.YAML.parse(await Bun.file(new URL("slack-app.yaml", root)).text()) as Manifest, options);
    const configToken = action === "create" ? await configurationToken(options.newApp, signal) : undefined;
    callback = startCallback(options.reauthPort);
    const redirect = `http://localhost:${callback.port}/oauth/callback`;
    console.log(`Listening for Slack authorization at ${redirect}`);
    if (action === "reauth" && existing?.appId && existing.clientId) {
      app = { app_id: existing.appId, credentials: { client_id: existing.clientId } };
      console.log(`Approve access for existing app ${app.app_id} in your browser.`);
    } else {
      if (!configToken) throw new Error("No configuration token supplied.");
      manifest.oauth_config.redirect_urls = [redirect];
      manifest.oauth_config.pkce_enabled = true;
      console.log("Creating app with the permissions in slack-app.yaml…");
      await mkdir(configDirectory, { recursive: true, mode: 0o700 });
      app = await slackRequest<App>("apps.manifest.create", { manifest: JSON.stringify(manifest) }, `Bearer ${configToken}`, signal);
      if (app.app_id) await writeFile(pendingPath, app.app_id, { mode: 0o600 });
      if (!app.app_id || !app.credentials?.client_id) throw new Error("Slack returned incomplete app credentials.");
      console.log(`Created app ${app.app_id}. Approve access in your browser (workspace admin approval may be required).`);
    }
    const pkce = createPKCE();
    const url = authorizationURL(app, redirect, callback.state, manifest.oauth_config.scopes.user, pkce.challenge);
    console.log(`\n${url}\n`);
    openBrowser(url);
    const result = await waitFor(callback.result, signal);
    if (result.error) throw new Error("Slack authorization was declined or requires administrator approval.");
    const credentials = await exchangeUserToken(app, result.code!, redirect, manifest.oauth_config.scopes.user, pkce.verifier, signal);
    const identity = await slackRequest<{ team: string; user: string }>("auth.test", {}, `Bearer ${credentials.token}`, signal);
    credentials.appId = app.app_id;
    if (action === "reauth") {
      const latest = await loadCredentials();
      if (!latest || latest.appId !== app.app_id || latest.clientId !== credentials.clientId || latest.token !== existing?.token) {
        throw new Error("Saved Slack connection changed during sign-in. Restart before trying again.");
      }
    }
    await saveUserToken(credentialsPath, credentials.token, { ...credentials, appToken: action === "reauth" ? undefined : "" });
    saved = true;
    if (action === "create") await rm(pendingPath, { force: true });
    console.log(`Connected to ${identity.team} as ${identity.user}. Saved credentials to ${credentialsPath} (owner-only permissions).`);
    if (action === "reauth") return;
    await callback.stop();
    callback = undefined;
    if (!options.noSocket) {
      try { await setupSocket(credentials, signal, true); }
      catch (error) {
        console.log(`User authorization is saved. Run ${setupCommand} again to finish live events without creating another app.`);
        throw error;
      }
      console.log(`Setup complete. Run ${startCommand} and look for LIVE in the title.`);
    } else {
      console.log(`Setup complete; Socket Mode was skipped. Run ${startCommand}. Run ${setupCommand} later to add live events.`);
    }
  } finally {
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
    await callback?.stop();
    if (action === "create" && app?.app_id && !saved) {
      console.log(`App ${app.app_id} was created but setup did not finish. Existing credentials were not changed.`);
      console.log(`Install it manually at https://api.slack.com/apps/${app.app_id}/oauth or run ${setupCommand} --new-app to create another app.`);
    }
  }
}

async function configurationToken(newApp: boolean, signal: AbortSignal) {
    if (newApp) {
      console.log("This creates another Slack app. Your existing app will remain in the workspace. Only the local connection changes after authorization.");
    } else {
      const pending = await pendingApp();
      if (pending !== undefined) throw new Error(`A previous setup created a Slack app but did not finish. Open https://api.slack.com/apps/${encodeURIComponent(pending)}/oauth and follow the README's manual setup steps, or run ${setupCommand} --new-app to create another app.`);
    }
    console.log("This wizard will create the Slack app for you. Do not click Create New App.");
    console.log("Run this command on the same machine as your browser. Setup uses a local OAuth callback.");
    console.log("\nFirst, give the wizard permission to create an app in your workspace:");
    console.log("  1. Open https://api.slack.com/apps and sign in if needed.");
    console.log("  2. Below the app list, find Your App Configuration Tokens.");
    console.log("  3. Click Generate Token and select the workspace where you want to use slack-tui.");
    console.log("  4. Copy the generated access token (not the refresh token).");
    console.log("  5. Return here, paste it into the masked prompt, and press Enter.");
    console.log("\nThen the wizard will create the app and open Slack's permission-approval page.");
    console.log("The configuration token will not be saved.\n");
    openBrowser("https://api.slack.com/apps");
    return readSecret(signal);
}

if (import.meta.main) await setup(process.argv.slice(2)).catch(error => {
  console.error(error instanceof Error ? error.message : "Setup failed.");
  process.exitCode = 1;
});
