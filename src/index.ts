// Agent sessions: OC:x13-cachy:sal:ses_df0a63b8effesGcNc4BLpO6Hq5 Edited
// Agent sessions: OC:x13-cachy:sal:ses_df1a0a3d0ffezEfNl4eWrA0klm Edited
// Agent sessions: OC:x13-cachy:sal:ses_df1c1ceedffe0p5mflr3l2vNvR Edited
// Agent sessions: OC:x13-cachy:sal:ses_df58f4884ffeQ73n6oD4HRDj22 Edited
import {
  BoxRenderable, TextRenderable, ScrollBoxRenderable, InputRenderable,
  SelectRenderableEvents, TextareaRenderable, createCliRenderer,
  StyledText, bg, fg, italic, t, BorderChars, ImageRenderable, NativeImage, createHostClipboard, type HostClipboardService,
  createClipboard, createRendererClipboardAdapter, type ClipboardService, type Selection,
} from "@opentui/core";
import { Slack, Demo, channelName, displayText, isSidebarActive, laterTimestamp, messageText, updateReaction, type Channel, type Message } from "./slack";
import { ChannelSelect } from "./channel-select";
import { tokenProvider } from "./oauth";
import { credentialsPath } from "./config-paths";
import { setupCommand, demoCommand } from "./commands";
import { loadCredentials } from "./credentials";
import { clipboardImage, MAX_IMAGE_BYTES, type ImageAttachment } from "./attachment";
import { AvatarCache } from "./avatars";
import { defaultSettings, loadSettings, saveSettings, settingsPath, type Settings } from "./settings";
import { messageImages, MessageImageCache } from "./message-images";
import { renderEmoji } from "./emoji";
import { createHelpScreen } from "./help";
import { button } from "./button";
import { createMentionPicker } from "./mentions";
import { messageSelectionText } from "./message-selection";
import { restoreDraft } from "./drafts";
import { dmBotFilter, lastConversation } from "./last-conversation";
import { messageContent } from "./message-content";
import { connectLive, applyLiveEvent, eventChannel, isNewMessage, type LiveEvent } from "./live";
import { superviseReload, RELOAD_EXIT_CODE } from "./reload";
import { ThreadPanel } from "./thread-panel";
import { threadLabel } from "./threads";

await superviseReload();
const demo = process.argv.includes("--demo");
let settingsLoadError = "";
let settings: Settings = await loadSettings().catch(error => {
  settingsLoadError = `Could not load settings: ${String(error)}`;
  return { ...defaultSettings };
});
const credentials = demo ? undefined : await (async () => {
  const saved = await loadCredentials();
  if (saved) return saved;
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error(`Run ${setupCommand} in an interactive terminal to connect Slack.`);
  }
  const { setup } = await import("./setup");
  await setup([]);
  return await loadCredentials();
})().catch(error => {
  console.error(error instanceof Error ? error.message : "Unable to load credentials.");
  process.exit(1);
});
if (!demo && !credentials) {
  console.error(`Run ${setupCommand} to connect Slack.\nCredentials are stored in ${credentialsPath}.\nOr try: ${demoCommand}`);
  process.exit(1);
}
const chat = demo ? new Demo() : new Slack(tokenProvider(credentials!, credentialsPath));
const renderer = await createCliRenderer({ exitOnCtrlC: true });
const reactionPickerIcon = NativeImage.decode(await Bun.file(new URL("../assets/reaction-picker.png", import.meta.url)).bytes());
renderer.once("destroy", () => reactionPickerIcon.dispose());
const root = new BoxRenderable(renderer, { width: "100%", height: "100%", flexDirection: "column", backgroundColor: "#191724" });
renderer.root.add(root);
const title = new TextRenderable(renderer, { content: " slack-tui · Connecting…", height: 1, fg: "#c4a7e7" });
root.add(title);
const body = new BoxRenderable(renderer, {
  flexDirection: "row", flexGrow: 1, minHeight: 0,
  onMouseDown(event) {
    if (event.button === 0 && thread.open && !threadNarrow && event.x === thread.pane.x) {
      threadDrag = { x: event.x, width: thread.pane.width };
      event.stopPropagation();
      return;
    }
    if (event.button !== 0 || (event.x !== sidebar.x + sidebar.width - 1 && event.x !== (threadNarrow ? thread.pane.x : pane.x))) return;
    dragStart = { x: event.x, width: sidebar.width };
    event.stopPropagation();
  },
  onMouseDrag(event) {
    if (threadDrag) {
      const available = body.width - sidebar.width;
      threadRatio = Math.max(0.25, Math.min(0.65, (threadDrag.width + threadDrag.x - event.x) / available));
      layoutThread();
      event.stopPropagation();
      return;
    }
    if (!dragStart) return;
    preferredSidebarWidth = dragStart.width + event.x - dragStart.x;
    resizeSidebar();
    event.stopPropagation();
  },
  onMouseUp() { finishDrag(); threadDrag = undefined; },
  onMouseDragEnd() { finishDrag(); threadDrag = undefined; },
});
root.add(body);
const sidebar = new BoxRenderable(renderer, { width: 28, flexShrink: 0, border: true, title: "Conversations", borderColor: "#524f67" });
body.add(sidebar);
const tabRow = new BoxRenderable(renderer, { flexDirection: "row", height: 1, flexShrink: 0 });
sidebar.add(tabRow);
const sidebarTabs = ["Channels", "DMs"].map(label => {
  const isDM = label === "DMs";
  const tab = new TextRenderable(renderer, {
    content: ` ${label} `, height: 1, selectable: false,
    onMouseDown(event) {
      if (event.button !== 0) return;
      switchSidebar(isDM);
      event.stopPropagation();
    },
  });
  tabRow.add(tab);
  return { tab, isDM };
});
const search = new InputRenderable(renderer, {
  placeholder: "/ Search names", width: "100%", flexShrink: 0,
  backgroundColor: "#191724", focusedBackgroundColor: "#403d52",
});
sidebar.add(search);
const menu = new ChannelSelect(renderer, {
  width: "100%", flexGrow: 1, minHeight: 0, options: [], showDescription: false,
  backgroundColor: "#191724", textColor: "#bebdcf", selectedBackgroundColor: "#403d52",
  selectedTextColor: "#f6c177",
});
sidebar.add(menu);
let preferredSidebarWidth = 28;
let dragStart: { x: number; width: number } | undefined;
function resizeSidebar() {
  const available = Math.max(0, body.width);
  const minimum = Math.min(18, Math.floor(available / 3));
  const maximum = Math.max(minimum, available - Math.min(30, Math.floor(available * 2 / 3)));
  sidebar.width = Math.max(minimum, Math.min(maximum, preferredSidebarWidth));
  if (typeof thread !== "undefined") layoutThread();
}
function finishDrag() {
  if (!dragStart) return;
  dragStart = undefined;
  preferredSidebarWidth = sidebar.width;
}
body.on("resize", resizeSidebar);
const pane = new BoxRenderable(renderer, { flexGrow: 1, minWidth: 0, flexDirection: "column" });
body.add(pane);
const chatSection = new BoxRenderable(renderer, {
  flexGrow: 1, minHeight: 2, flexDirection: "column",
  border: ["top", "left", "right"], borderColor: "#524f67",
});
pane.add(chatSection);
const heading = new TextRenderable(renderer, { content: "Select a conversation", height: 1, fg: "#9ccfd8" });
const headingRow = new BoxRenderable(renderer, { flexDirection: "row", alignItems: "center", columnGap: 1, flexShrink: 0, backgroundColor: "#272735FF" });
const headingPhoto = new BoxRenderable(renderer, { width: 5, height: 2, flexShrink: 0, visible: false });
const headingPresence = new TextRenderable(renderer, { height: 1, visible: false, flexShrink: 0 });
headingRow.add(headingPhoto);
headingRow.add(heading);
headingRow.add(headingPresence);
chatSection.add(headingRow);
const scroll = new ScrollBoxRenderable(renderer, { flexGrow: 1, minHeight: 0, scrollX: false, stickyScroll: true, stickyStart: "bottom" });
chatSection.add(scroll);
const messages = new BoxRenderable(renderer, { width: "100%", flexDirection: "column", flexShrink: 0 });
scroll.add(messages);
const avatarCache = new AvatarCache();
menu.showPhotos = settings.showProfilePhotos;
menu.avatarSource = user => {
  const url = chat.avatars.get(user);
  return url ? avatarCache.get(url) : undefined;
};
const messageImageCache = new MessageImageCache(image => chat.readImage(image));
let messageRenderVersion = 0;
function clearMessages() {
  closeReactionPalette();
  messageRenderVersion++;
  for (const child of [...messages.getChildren()]) {
    messages.remove(child);
    child.destroyRecursively();
  }
}
function showMessageStatus(content: string) {
  clearMessages();
  messages.add(new TextRenderable(renderer, { content, fg: "#bebdcf" }));
}
const composerSection = new BoxRenderable(renderer, {
  flexDirection: "column", flexShrink: 0, border: true, borderColor: "#524f67",
  customBorderChars: { ...BorderChars.single, topLeft: "├", topRight: "┤" },
});
pane.add(composerSection);
const attachmentBox = new BoxRenderable(renderer, {
  width: "100%", height: 7, flexShrink: 0, flexDirection: "row", visible: false, backgroundColor: "#26233a",
});
const attachmentPreview = new ImageRenderable(renderer, {
  width: 18, height: 6, fit: "fit",
  onError: () => report("Image attached; preview unavailable. Enter sends it; Ctrl+G removes it."),
});
attachmentBox.add(attachmentPreview);
const attachmentDetails = new BoxRenderable(renderer, { flexGrow: 1, minWidth: 0, flexDirection: "column" });
attachmentBox.add(attachmentDetails);
const attachmentLabel = new TextRenderable(renderer, { content: "", fg: "#b8b8b8", wrapMode: "word" });
attachmentDetails.add(attachmentLabel);
attachmentDetails.add(button(renderer, "Remove image · Ctrl+G", removeImage));
composerSection.add(attachmentBox);
let composerExpanded = false;
let lastComposerClick: { time: number; x: number; y: number } | undefined;
const composer = new TextareaRenderable(renderer, {
  width: "100%", height: 1, flexShrink: 0, minHeight: 1,
  placeholder: "Message…", backgroundColor: "#191724", focusedBackgroundColor: "#191724",
  keyBindings: [{ name: "return", action: "submit" }],
  onSubmit: () => { void sendMessage(); },
  onMouseDown(event) {
    if (event.button !== 0) return;
    const now = Date.now();
    if (lastComposerClick && now - lastComposerClick.time < 400
      && Math.abs(event.x - lastComposerClick.x) <= 1 && Math.abs(event.y - lastComposerClick.y) <= 1) {
      setComposerExpanded(true);
      lastComposerClick = undefined;
    } else {
      lastComposerClick = { time: now, x: event.x, y: event.y };
    }
  },
});
composerSection.add(composer);
const mentions = createMentionPicker(renderer, composerSection, composer, chat.users);
let threadRatio = 0.4;
let threadNarrow = false;
let hiddenChannelScroll = 0;
let threadDrag: { x: number; width: number } | undefined;
let threadReturnFocus: "menu" | "composer" = "composer";
const thread = new ThreadPanel(renderer, chat, {
  render: (items, container) => renderMessageList(items, container, true),
  report,
  layout: layoutThread,
  closed() {
    closeReactionPalette();
    if (threadReturnFocus === "menu") menu.focus(); else composer.focus();
    updateFooter();
  },
  canRender: () => !closed && !editing && !helpOpen && !settingsOpen && !reactionPalette && !renderer.getSelection()?.getSelectedText(),
  summary(channel, parent) {
    if (selected?.id !== channel) return;
    currentMessages = currentMessages.map(message => message.ts === parent.ts ? { ...message, ...parent } : message);
    liveDirty = true;
    scheduleLiveRender();
  },
});
body.add(thread.pane);
function layoutThread() {
  const available = Math.max(0, body.width - sidebar.width);
  const wasNarrow = threadNarrow;
  threadNarrow = thread.open && available < 85;
  if (threadNarrow && !wasNarrow) hiddenChannelScroll = scroll.scrollTop;
  pane.visible = !threadNarrow;
  if (wasNarrow && !threadNarrow) scroll.scrollTo(hiddenChannelScroll);
  thread.pane.visible = thread.open;
  thread.pane.width = threadNarrow ? available : Math.max(30, Math.floor(available * threadRatio));
  thread.setNarrow(threadNarrow);
}
function openThread(message: Message) {
  if (!selected) return;
  closeReactionPalette();
  if (!thread.open) threadReturnFocus = menu.focused ? "menu" : "composer";
  void thread.show(selected.id, message, channelName(selected, chat.users));
}
function setComposerExpanded(expanded: boolean) {
  composerExpanded = expanded;
  scroll.visible = !expanded;
  chatSection.flexGrow = expanded ? 0 : 1;
  composerSection.flexGrow = expanded ? 1 : 0;
  composerSection.border = expanded ? ["left", "right", "bottom"] : true;
  composer.height = expanded ? "auto" : 1;
  composer.flexGrow = expanded ? 1 : 0;
  if (expanded) composer.focus();
  updateFooter();
}
const status = new TextRenderable(renderer, { content: "Connecting…", height: 1, fg: "#908caa" });
let ownUserId: string | undefined;
const paletteNames = ["+1", "-1", "heart", "tada", "smile", "joy", "eyes", "clap", "raised_hands",
  "fire", "rocket", "white_check_mark", "pray", "sunglasses", "wave", "star"];
function reactionIcon(name: string) {
  // The emoji-style heart has inconsistent cell width across terminals.
  return name === "heart" ? "💗" : renderEmoji(`:${name}:`);
}
let reactionPalette: BoxRenderable | undefined;
let reactionOverlay: BoxRenderable | undefined;
let reactionAnchor: BoxRenderable | undefined;
let reactionKey: ((name: string) => boolean) | undefined;
function closeReactionPalette() {
  if (reactionAnchor && !reactionAnchor.isDestroyed) reactionAnchor.height = 1;
  reactionOverlay?.destroyRecursively();
  reactionOverlay = undefined;
  reactionAnchor = undefined;
  reactionKey = undefined;
  reactionPalette = undefined;
}
function toggleReactionPalette(message: Message, picker: BoxRenderable, notice: TextRenderable, inThread = false) {
  const paletteScroll = inThread ? thread.scroll : scroll;
  const wasOpen = reactionAnchor === picker;
  closeReactionPalette();
  if (wasOpen) return;
  const overlay = new BoxRenderable(renderer, {
    position: "absolute", left: 0, top: 0, width: "100%", height: "100%", zIndex: 1000,
    onMouseDown(event) {
      event.preventDefault();
      event.stopPropagation();
      closeReactionPalette();
    },
  });
  reactionOverlay = overlay;
  reactionAnchor = picker;
  renderer.root.add(overlay);
  const palette = new BoxRenderable(renderer, {
    position: "absolute", left: picker.x + 3, top: picker.y,
    flexDirection: "row", flexWrap: "wrap",
    width: Math.max(6, Math.min(42, renderer.width - picker.x - 4)),
    border: true, borderStyle: "single", borderColor: "#686868", backgroundColor: "#272735FF",
    onMouseDown(event) { event.preventDefault(); event.stopPropagation(); },
  });
  reactionPalette = palette;
  overlay.add(palette);
  const choices: TextRenderable[] = [];
  let highlighted = 0;
  function highlight(index: number) {
    highlighted = index;
    choices.forEach((choice, i) => { choice.bg = i === index ? "#505064FF" : "#272735FF"; });
  }
  function choose(name: string) {
    closeReactionPalette();
    const mine = message.reactions?.some(item => item.name === name && ownUserId && item.users?.includes(ownUserId));
    void react(message, name, !mine, notice, inThread);
  }
  for (const name of paletteNames) {
    const index = choices.length;
    const choice = button(renderer, reactionIcon(name), () => choose(name),
      { background: "#272735FF", hover: "#505064FF", foreground: "#bebdcf" });
    choice.onMouseOver = () => highlight(index);
    choice.onMouseOut = () => highlight(highlighted);
    choices.push(choice);
    palette.add(choice);
  }
  highlight(0);
  reactionKey = name => {
    if (name === "escape") { closeReactionPalette(); return true; }
    if (["return", "enter", "space"].includes(name)) { choose(paletteNames[highlighted]!); return true; }
    if (name === "left" || name === "right") {
      highlight((highlighted + (name === "left" ? -1 : 1) + choices.length) % choices.length);
      return true;
    }
    if (name === "up" || name === "down") {
      const current = choices[highlighted]!;
      const rows = [...new Set(choices.map(choice => choice.y))].sort((a, b) => a - b);
      const row = (rows.indexOf(current.y) + (name === "up" ? -1 : 1) + rows.length) % rows.length;
      const next = choices.map((choice, index) => ({ choice, index }))
        .filter(({ choice }) => choice.y === rows[row])
        .sort((a, b) => Math.abs(a.choice.x - current.x) - Math.abs(b.choice.x - current.x))[0]!;
      highlight(next.index);
      return true;
    }
    return false;
  };
  function positionPalette() {
    if (reactionPalette !== palette) return;
    palette.left = Math.max(0, Math.min(picker.x + 3, renderer.width - palette.width));
    palette.top = Math.max(0, Math.min(picker.y, renderer.height - palette.height));
  }
  overlay.on("resize", () => paletteScroll.afterLayout(positionPalette));
  paletteScroll.afterLayout(() => {
    if (reactionPalette !== palette) return;
    // Reserve space in the message row, even though the popup paints above the UI.
    picker.height = palette.height;
    paletteScroll.afterLayout(() => {
      if (reactionPalette !== palette) return;
      paletteScroll.scrollChildIntoView(picker);
      paletteScroll.afterLayout(positionPalette);
    });
  });
}
const pendingReactions = new Set<string>();
async function react(message: Message, name: string, add: boolean, notice: TextRenderable, inThread = false) {
  const channel = selected?.id;
  if (!channel || !ownUserId || !(inThread ? thread.items : currentMessages).includes(message)) return;
  const key = JSON.stringify([channel, message.ts, name]);
  if (pendingReactions.has(key)) return;
  pendingReactions.add(key);
  notice.content = `${add ? "Adding" : "Removing"} :${name}:…`;
  notice.visible = true;
  try {
    await chat.setReaction(channel, message.ts, name, add);
    if (closed || channel !== selected?.id) return;
    const current = (inThread ? thread.items : currentMessages).find(item => item.ts === message.ts);
    if (!current) return;
    updateReaction(current, ownUserId, name, add);
    if (thread.open) thread.update(current);
    const channelMessage = currentMessages.find(item => item.ts === message.ts);
    if (channelMessage && channelMessage !== current) channelMessage.reactions = current.reactions;
    const position = scroll.scrollTop;
    renderMessages();
    scroll.scrollTo(position);
    report(`Reaction ${add ? "added" : "removed"}: :${name}:`);
  } catch (error) {
    const reason = String(error).includes("missing_scope")
      ? "Add reactions:write to your Slack app’s User Token Scopes, then reinstall and reconnect with the updated user token."
      : String(error);
    const failure = `Could not ${add ? "add" : "remove"} :${name}: — ${reason}`;
    if (!notice.isDestroyed) notice.content = failure;
    report(failure);
  } finally { pendingReactions.delete(key); }
}
let editing: { channel: string; ts: string; inThread: boolean } | undefined;
let savingEdit = false;
let deleteTarget: { channel: string; ts: string; inThread: boolean } | undefined;
let deleting = false;
const deleteScreen = new BoxRenderable(renderer, {
  visible: false, flexGrow: 1, justifyContent: "center", alignItems: "center", focusable: true,
});
root.add(deleteScreen);
const deleteDialog = new BoxRenderable(renderer, {
  width: "90%", maxWidth: 64, border: true, borderColor: "#eb6f92", title: "Delete message?", paddingX: 1,
});
deleteScreen.add(deleteDialog);
const deletePreview = new TextRenderable(renderer, { wrapMode: "word" });
deleteDialog.add(deletePreview);
const deleteActions = new BoxRenderable(renderer, { flexDirection: "row", columnGap: 1, height: 1 });
deleteDialog.add(deleteActions);
deleteActions.add(button(renderer, "Cancel", closeDelete));
deleteActions.add(button(renderer, "Delete", () => void confirmDelete(), { background: "#eb6f92" }));
function openDelete(message: Message, inThread: boolean) {
  if (!selected || deleteTarget || !chat.canDelete(message)) return;
  deleteTarget = { channel: selected.id, ts: message.ts, inThread };
  const text = messageText(message, chat.users) || message.files?.[0]?.name || "(no text)";
  const chars = Array.from(text);
  const count = currentMessages.find(item => item.ts === message.ts)?.reply_count ?? message.reply_count ?? 0;
  deletePreview.content = t`${chars.slice(0, 300).join("").replace(/\s+/g, " ")}${chars.length > 300 ? "…" : ""}\n${italic(`↳ ${count} ${count === 1 ? "reply" : "replies"}`)}`;
  body.visible = false;
  deleteScreen.visible = true;
  updateFooter();
  queueMicrotask(() => { if (deleteTarget) deleteScreen.focus(); });
}
function closeDelete() {
  if (deleting || !deleteTarget) return;
  const { inThread } = deleteTarget;
  deleteTarget = undefined;
  deleteScreen.visible = false;
  body.visible = true;
  if (inThread && thread.open) thread.composer.focus(); else composer.focus();
}
async function confirmDelete() {
  if (deleting || !deleteTarget) return;
  const { channel, ts } = deleteTarget;
  deleting = true;
  try {
    await chat.deleteMessage(channel, ts);
    if (closed) return;
    if (thread.channel === channel && thread.rootTs === ts) thread.close();
    receiveLive({ type: "message", subtype: "message_deleted", channel, deleted_ts: ts });
    report("Message deleted.");
  } catch (error) {
    report(`Message not deleted: ${String(error)}`);
  } finally {
    deleting = false;
    if (!closed) closeDelete();
  }
}
const editScreen = new BoxRenderable(renderer, {
  flexGrow: 1, minHeight: 0, flexDirection: "column", border: true, title: "Edit sent message", visible: false,
});
root.add(editScreen);
const editText = new TextareaRenderable(renderer, { flexGrow: 1, minHeight: 1 });
editScreen.add(editText);
const editActions = new BoxRenderable(renderer, { flexDirection: "row", height: 1, columnGap: 1 });
editScreen.add(editActions);
editActions.add(button(renderer, "Save", saveEdit));
editActions.add(button(renderer, "Cancel", cancelEdit));
function openEdit(message: Message, inThread = false) {
  if (!selected || editing) return;
  editing = { channel: selected.id, ts: message.ts, inThread };
  body.visible = false;
  editScreen.visible = true;
  restoreDraft(editText, message.text ?? "");
  // Let mouse-down focus handling finish on the old message header first.
  queueMicrotask(() => { if (editing) editText.focus(); });
}
function cancelEdit() {
  if (savingEdit) return;
  const returnToThread = editing?.inThread;
  editing = undefined;
  editScreen.visible = false;
  body.visible = true;
  if (returnToThread && thread.open) thread.composer.focus(); else composer.focus();
}
async function saveEdit() {
  if (!editing || savingEdit) return;
  const text = editText.plainText;
  if (!text.trim()) { report("Enter some text before saving."); return; }
  const { channel, ts } = editing;
  savingEdit = true;
  try {
    await chat.edit(channel, ts, text);
    if (closed) return;
    const message = currentMessages.find(message => message.ts === ts);
    const reply = thread.items.find(message => message.ts === ts);
    if (reply && thread.channel === channel) thread.update({ ...reply, text });
    if (message && selected?.id === channel) {
      message.text = text;
      const position = scroll.scrollTop;
      renderMessages();
      scroll.scrollTo(position);
    }
  } catch (error) {
    report(`Edit not saved: ${String(error)}`);
    return;
  } finally { savingEdit = false; }
  cancelEdit();
  report("Message edited.");
}
let settingsOpen = false;
let settingsSaving = false;
let returnToComposer = false;
let settingsReturnToThread = false;
let helpOpen = false;
let helpReturnToComposer = false;
let helpReturnToThread = false;
const settingsScreen = new BoxRenderable(renderer, {
  flexGrow: 1, minHeight: 0, flexDirection: "column", padding: 1,
  border: true, title: "Settings", borderColor: "#524f67", visible: false, focusable: true,
});
root.add(settingsScreen);
const photosRow = new BoxRenderable(renderer, { flexDirection: "row", height: 2, columnGap: 1 });
settingsScreen.add(photosRow);
photosRow.add(new TextRenderable(renderer, { content: "Show profile photos:", fg: "#bebdcf" }));
const photosSetting = button(renderer, "", toggleProfilePhotos);
photosRow.add(photosSetting);
const settingsNotice = new TextRenderable(renderer, { content: "", fg: "#908caa", wrapMode: "word" });
settingsScreen.add(settingsNotice);
const settingsBack = button(renderer, "Back to chat · Esc / F2", closeSettings);
settingsBack.marginTop = 1;
settingsScreen.add(settingsBack);
function updateSettingsScreen() {
  photosSetting.content = ` ${settings.showProfilePhotos ? "Yes" : "No"}${settingsSaving ? " · Saving…" : ""} `;
  settingsNotice.content = `${settingsLoadError || "Click or press Space / Enter to toggle. Changes save automatically."}\n\nStored in ${settingsPath}`;
}
function openSettings() {
  if (settingsOpen) return;
  returnToComposer = composer.focused;
  settingsReturnToThread = thread.composer.focused;
  settingsOpen = true;
  body.visible = false;
  settingsScreen.visible = true;
  updateSettingsScreen();
  settingsScreen.focus();
}
function closeSettings() {
  if (!settingsOpen) return;
  settingsOpen = false;
  settingsScreen.visible = false;
  body.visible = true;
  if (settingsReturnToThread && thread.open) thread.composer.focus();
  else if (returnToComposer) composer.focus(); else menu.focus();
}
async function toggleProfilePhotos() {
  if (settingsSaving || !settingsOpen) return;
  settingsSaving = true;
  updateSettingsScreen();
  const next = { ...settings, showProfilePhotos: !settings.showProfilePhotos };
  try {
    await saveSettings(next);
    settings = next;
    menu.showPhotos = settings.showProfilePhotos;
    menu.requestRender();
    if (!closed && selected) updateHeading(selected);
    settingsLoadError = "";
    if (!closed && currentMessages.length) {
      const position = scroll.scrollTop;
      renderMessages();
      scroll.scrollTo(position);
    }
    if (thread.open) thread.draw();
  } catch (error) {
    settingsLoadError = `Could not save settings: ${String(error)}`;
  } finally {
    settingsSaving = false;
    if (!closed) updateSettingsScreen();
  }
}
const help = createHelpScreen(renderer, closeHelp);
root.add(help.screen);
function openHelp() {
  if (helpOpen) return;
  helpReturnToComposer = composer.focused;
  helpReturnToThread = thread.composer.focused;
  helpOpen = true;
  body.visible = false;
  settingsScreen.visible = false;
  help.screen.visible = true;
  help.scroll.scrollTo(0);
  help.screen.focus();
}
function closeHelp() {
  if (!helpOpen) return;
  helpOpen = false;
  help.screen.visible = false;
  settingsScreen.visible = settingsOpen;
  body.visible = !settingsOpen;
  if (settingsOpen) settingsScreen.focus();
  else if (helpReturnToThread && thread.open) thread.composer.focus();
  else if (helpReturnToComposer) composer.focus();
  else menu.focus();
}
root.add(status);
const footer = new TextRenderable(renderer, { height: 1, fg: "#908caa" });
root.add(footer);
function updateFooter() {
  // Help has its own navigation hints beneath the scroll area.
  footer.visible = !helpOpen;
  if (helpOpen) return;
  if (deleteTarget) footer.content = " Y: delete · Esc/N: cancel";
  else if (editing) footer.content = " Ctrl+S: save edit · Enter: newline · Esc: cancel";
  else if (settingsOpen) footer.content = " Space/Enter: toggle · Esc: back · F1: help";
  else if (search.focused) footer.content = " Type a name · ↑↓: choose · Enter: open · Esc: clear · F1: help";
  else if (thread.composer.focused) {
    footer.content = " Enter: reply · Shift+Enter: newline · Ctrl+V: paste · Esc: close thread · Tab: sidebar · F1: help";
  }
  else if (composer.focused) {
    footer.content = ` Enter: send · Shift+Enter: newline · ${composerExpanded ? "Esc: collapse" : "Ctrl+V: paste"} · Tab: ${thread.open ? "thread" : "sidebar"} · F1: help`;
  } else {
    footer.content = " /: search · ↑↓: choose · Enter/Space: open · Ctrl+D: DMs · Ctrl+L: active/all · Tab: write · F1: help";
  }
}
for (const pane of [menu, search, composer, thread.composer, editText, settingsScreen, help.screen]) pane.on("focused", updateFooter);

let selected: Channel | undefined;
let lastOpened: ReturnType<typeof lastConversation> | undefined;
let allChannels: Channel[] = [];
let showDMs = false;
let showAll = false;
let hideBots = false;
let savedBotFilter: ReturnType<typeof dmBotFilter> | undefined;
const locallyRead = new Map<string, string>();
let checkingUnread = false;
let checkingPresence = false;
function updateHeadingPresence(channel: Channel) {
  headingPresence.visible = !!channel.is_im;
  if (!channel.is_im) return;
  const active = channel.presence === "active";
  headingPresence.content = active ? "● Active" : channel.presence === "away" ? "○ Away" : "· Unknown";
  headingPresence.fg = active ? "#9ccf88" : "#908caa";
}
function updateHeading(channel: Channel) {
  const name = channelName(channel, chat.users);
  heading.content = channel.is_im ? name.replace(/^@ /, "") : name;
  updateHeadingPresence(channel);
  for (const child of [...headingPhoto.getChildren()]) child.destroyRecursively();
  headingPhoto.visible = !!channel.is_im && settings.showProfilePhotos;
  if (!headingPhoto.visible) return;
  const initials = name.replace(/^@ /, "").trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join("").toUpperCase();
  const fallback = new TextRenderable(renderer, { content: initials, width: 5, height: 2, fg: "#b8b8b8", bg: "#403d52", selectable: false });
  headingPhoto.add(fallback);
  const url = channel.user && chat.avatars.get(channel.user);
  if (url) void avatarCache.get(url).then(bytes => {
    if (!bytes || closed || fallback.isDestroyed) return;
    const photo = new ImageRenderable(renderer, {
      width: 5, height: 2, position: "absolute", fit: "fit",
      onLoad: () => { if (!fallback.isDestroyed) fallback.visible = false; },
      onError: () => { if (!fallback.isDestroyed) fallback.visible = true; },
    });
    headingPhoto.add(photo);
    photo.source = bytes;
  });
}
async function refreshPresence() {
  if (checkingPresence || closed) return;
  checkingPresence = true;
  const visible = new Set(menu.options.map(option => option.value.id));
  const channels = allChannels.filter(channel => channel.is_im && channel.user)
    .sort((a, b) => Number(visible.has(b.id)) - Number(visible.has(a.id))
      || Number(isSidebarActive(b)) - Number(isSidebarActive(a)));
  const checked = new Set<string>();
  try {
    for (const channel of channels) {
      if (closed) break;
      const user = channel.user!;
      if (checked.has(user)) continue;
      checked.add(user);
      const presence = await chat.presence(user);
      if (closed) break;
      for (const dm of channels) {
        if (dm.user === user) dm.presence = presence;
      }
      menu.requestRender();
      if (selected?.is_im && selected.user === user) updateHeadingPresence(selected);
      if (!demo) await new Promise(resolve => setTimeout(resolve, 1300));
    }
  } catch (error) {
    report(`Presence check paused: ${String(error)} · Ctrl+R to retry`);
  } finally {
    checkingPresence = false;
  }
}
async function refreshUnread() {
  if (checkingUnread || closed) return;
  checkingUnread = true;
  // Prioritize the current sidebar; spread requests across time to respect Slack's
  // per-method rate limits. This is a single sweep, not continuous polling.
  const visible = new Set(menu.options.map(option => option.value.id));
  const channels = [...allChannels].sort((a, b) => Number(visible.has(b.id)) - Number(visible.has(a.id)));
  try {
    for (const channel of channels) {
      if (closed) break;
      const cursor = locallyRead.get(channel.id);
      const revision = liveRevision;
      const unread = await chat.unread(channel.id, cursor);
      if (closed) break;
      // A history load completed while this request was in flight.
      if (cursor === locallyRead.get(channel.id)
        && !liveJournal.some(item => item.revision > revision && eventChannel(item.event) === channel.id)) {
        channel.unread = unread;
        menu.requestRender();
      }
      if (!demo) await new Promise(resolve => setTimeout(resolve, 1300));
    }
  } catch (error) {
    report(`Unread check paused: ${String(error)} · Ctrl+R to retry`);
  } finally {
    checkingUnread = false;
  }
}
function readLocally(channel: Channel, messages: Message[]) {
  let cursor = locallyRead.get(channel.id);
  for (const message of messages) cursor = laterTimestamp(cursor, message.ts);
  if (cursor) locallyRead.set(channel.id, cursor);
  channel.unread = false;
  menu.requestRender();
}
function switchSidebar(dms: boolean) {
  if (showDMs !== dms) {
    showDMs = dms;
    search.value = "";
    updateSidebar();
    if (showDMs) void refreshPresence();
  }
  menu.focus();
}
function toggleBotFilter() {
  if (!savedBotFilter) return;
  hideBots = !hideBots;
  updateSidebar();
  try { savedBotFilter.save(hideBots); }
  catch (error) { report(`Could not save DM filter: ${String(error)}`); }
}
function updateSidebar(preferredId = selected?.id) {
  const query = search.value.trim().toLowerCase();
  const channels = allChannels.filter(channel => !!channel.is_im === showDMs
    && !(showDMs && hideBots && channel.user && chat.botUsers.has(channel.user))
    && (query ? channelName(channel, chat.users).toLowerCase().includes(query)
      : showAll || channel.id === preferredId || isSidebarActive(channel)));
  sidebar.title = query ? `Matches (${channels.length})` : `${showAll ? "All" : "Active"} (${channels.length})`;
  for (const { tab, isDM } of sidebarTabs) {
    tab.bg = isDM === showDMs ? "#403d52" : "#191724";
    tab.fg = isDM === showDMs ? "#f6c177" : "#bebdcf";
  }
  menu.options = channels.map(channel => ({ name: channelName(channel, chat.users), description: "", value: channel }));
  const index = channels.findIndex(channel => channel.id === preferredId);
  menu.setSelectedIndex(Math.max(0, index));
}
let currentMessages: Message[] = [];
let generation = 0;
let sending = false;
let closed = false;
const drafts = new Map<string, string>();
const imageDrafts = new Map<string, ImageAttachment>();
let clipboard: HostClipboardService | undefined;
let copyClipboard: ClipboardService | undefined;
let copyQueue = Promise.resolve();
let copyGeneration = 0;
let readingClipboard = false;
let pasteGeneration = 0;
let live: ReturnType<typeof connectLive> | undefined;
let liveRevision = 0;
const liveJournal: { revision: number; event: LiveEvent }[] = [];
let liveDirty = false;
let loadingHistory = false;
let liveTimer: ReturnType<typeof setTimeout> | undefined;
let liveReadTimer: ReturnType<typeof setTimeout> | undefined;
let resyncTimer: ReturnType<typeof setTimeout> | undefined;
let syncingLive = false;
const discoveringChannels = new Set<string>();
function eventsSince(messages: Message[], channel: string, revision: number) {
  for (const item of liveJournal) {
    if (item.revision > revision && eventChannel(item.event) === channel) messages = applyLiveEvent(messages, item.event);
  }
  return messages;
}
function scheduleLiveRender() {
  if (closed || liveTimer) return;
  liveTimer = setTimeout(() => {
    liveTimer = undefined;
    if (!liveDirty || closed) return;
    if (loadingHistory || sending || editing || settingsOpen || helpOpen || composerExpanded
      || reactionPalette || renderer.getSelection()?.getSelectedText()) {
      scheduleLiveRender();
      return;
    }
    const position = scroll.scrollTop;
    const atBottom = position + scroll.viewport.height >= scroll.scrollHeight - 1;
    liveDirty = false;
    renderMessages();
    scroll.scrollTo(atBottom ? Infinity : position);
    if (atBottom && selected && !threadNarrow) {
      if (liveReadTimer) clearTimeout(liveReadTimer);
      const channel = selected;
      const latest = currentMessages.at(-1)?.ts;
      liveReadTimer = setTimeout(() => {
        liveReadTimer = undefined;
        if (closed || selected !== channel || loadingHistory || editing || helpOpen || settingsOpen || composerExpanded || threadNarrow
          || scroll.scrollTop + scroll.viewport.height < scroll.scrollHeight - 1 || !latest) return;
        readLocally(channel, [{ ts: latest }]);
        void chat.markRead(channel.id, latest).catch(() => report("Live messages received; Slack read update failed. Ctrl+R to retry."));
      }, 600);
    }
  }, 150);
}
function receiveLive(event: LiveEvent) {
  if (closed) return;
  thread.receive(event);
  const id = eventChannel(event);
  if (!id) return;
  liveJournal.push({ revision: ++liveRevision, event });
  if (liveJournal.length > 2000) liveJournal.shift();
  const incoming = isNewMessage(event);
  const channel = allChannels.find(channel => channel.id === id);
  if (channel && incoming) {
    if (event.user !== ownUserId) channel.unread = true;
    // A message makes a dormant/closed conversation relevant again.
    channel.properties = { ...channel.properties, is_dormant: false };
    if (channel.is_im || channel.is_mpim) channel.is_open = true;
    updateSidebar(menu.getSelectedOption()?.value?.id);
    if (event.user !== ownUserId && selected?.id !== id) report(`New message · ${channelName(channel, chat.users)}`);
  } else if (!channel && incoming && !discoveringChannels.has(id)) {
    discoveringChannels.add(id);
    void chat.conversation(id).then(channel => {
      if (closed || allChannels.some(item => item.id === id)) return;
      channel.unread = event.user !== ownUserId;
      channel.properties = { ...channel.properties, is_dormant: false };
      allChannels.push(channel);
      allChannels.sort((a, b) => Number(!!a.is_im) - Number(!!b.is_im) || channelName(a, chat.users).localeCompare(channelName(b, chat.users)));
      updateSidebar(menu.getSelectedOption()?.value?.id);
    }).catch(() => report("New conversation received, but its details could not be loaded."))
      .finally(() => discoveringChannels.delete(id));
  }
  if (selected?.id === id) {
    currentMessages = applyLiveEvent(currentMessages, event);
    liveDirty = true;
    scheduleLiveRender();
  }
}
// Catch up the open conversation after initial connection or reconnection.
// Events arriving during the HTTP request are replayed over its snapshot.
function scheduleLiveResync(delay = 500) {
  if (closed || resyncTimer) return;
  resyncTimer = setTimeout(() => {
    resyncTimer = undefined;
    void resyncLive();
  }, delay);
}
async function resyncLive() {
  if (closed || syncingLive || !selected) return;
  if (loadingHistory || sending || editing || pendingReactions.size) { scheduleLiveResync(); return; }
  syncingLive = true;
  const channel = selected;
  const request = generation;
  const revision = liveRevision;
  try {
    const result = await chat.history(channel.id);
    if (closed || request !== generation || selected !== channel) return;
    currentMessages = eventsSince(result, channel.id, revision);
    liveDirty = true;
    scheduleLiveRender();
  } catch {
    report("Live catch-up delayed; retrying automatically.");
    scheduleLiveResync(15_000);
  } finally { syncingLive = false; }
}
renderer.once("destroy", () => {
  closed = true;
  thread.dispose();
  if (liveTimer) clearTimeout(liveTimer);
  if (liveReadTimer) clearTimeout(liveReadTimer);
  if (resyncTimer) clearTimeout(resyncTimer);
  void live?.stop().catch(() => {});
  imageDrafts.clear();
  void (copyClipboard ?? clipboard)?.dispose().catch(() => {});
});
function report(text: string) { if (!closed) status.content = displayText(text, chat.users); }
function hostClipboard() {
  return clipboard ??= createHostClipboard({ maxReadBytes: MAX_IMAGE_BYTES, timeoutMs: 5_000, maxImagePixels: 40_000_000 });
}
renderer.on("selection", (selection: Selection | null) => {
  if (closed || helpOpen || settingsOpen) return;
  const text = messageSelectionText(selection, messages) || messageSelectionText(selection, thread.messages);
  if (!text) return;
  const request = ++copyGeneration;
  // Serialize writes so an older clipboard operation cannot overwrite a newer selection.
  copyQueue = copyQueue.then(async () => {
    if (closed || request !== copyGeneration) return;
    copyClipboard ??= createClipboard({
      host: hostClipboard(), terminal: createRendererClipboardAdapter(renderer),
    });
    const result = await copyClipboard.writeText(text, { destination: "best-available" });
    if (closed || request !== copyGeneration) return;
    if (result.host.status === "written") report("Selection copied to clipboard");
    else if (result.terminal.status === "attempted") report("Selection sent to terminal clipboard");
    else report("Could not copy selection: clipboard unavailable or blocked by terminal settings");
  }).catch(error => {
    if (!closed && request === copyGeneration) report(`Could not copy selection: ${String(error)}`);
  });
});
function updateAttachment() {
  const image = selected ? imageDrafts.get(selected.id) : undefined;
  attachmentBox.visible = !!image;
  attachmentPreview.source = image?.bytes;
  attachmentLabel.content = image ? `${image.filename}\n${image.mimeType} · ${Math.ceil(image.bytes.length / 1024)} KiB\nAdd an optional caption below; Enter sends both.` : "";
}
function removeImage() {
  if (sending) { report("Wait for the current send to finish."); return; }
  pasteGeneration++;
  if (selected) imageDrafts.delete(selected.id);
  updateAttachment();
  composer.focus();
}
async function pasteClipboard() {
  if (readingClipboard || sending || thread.sending || !selected) return;
  const inThread = thread.open && thread.composer.focused;
  const threadKey = thread.key;
  const channel = selected.id;
  const request = ++pasteGeneration;
  readingClipboard = true;
  report("Reading clipboard…");
  try {
    const result = await hostClipboard().read({ preferredTypes: ["image/png", "image/jpeg", "image/webp", "image/gif", "text/plain"] });
    if (closed || request !== pasteGeneration || selected?.id !== channel || (inThread && thread.key !== threadKey)) return;
    if (result.status !== "read") {
      report(`Clipboard ${result.status}. Ctrl+V reads this machine's clipboard; terminal paste still works for text.`);
      return;
    }
    const { mimeType, bytes } = result.representation;
    if (mimeType === "text/plain") {
      const text = new TextDecoder().decode(bytes).replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
      if (inThread) thread.insertText(text);
      else {
        if (text.includes("\n")) setComposerExpanded(true);
        composer.insertText(text);
      }
      report("Text pasted");
    } else {
      const image = clipboardImage(bytes, mimeType);
      if (inThread) thread.attach(image);
      else { imageDrafts.set(channel, image); updateAttachment(); }
      report("Image attached · Enter sends image + caption · Ctrl+G removes");
    }
  } catch (error) { if (request === pasteGeneration) report(String(error)); }
  finally { readingClipboard = false; }
}
const shortMonth = new Intl.DateTimeFormat("en-US", { month: "short" });
function dateDivider(date: Date, currentYear: number) {
  const day = date.getDate();
  const suffix = day >= 11 && day <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[day % 10] ?? "th");
  const year = date.getFullYear() === currentYear ? "" : `, ${date.getFullYear()}`;
  const row = new BoxRenderable(renderer, { width: "100%", height: 1, flexShrink: 0, flexDirection: "row", marginBottom: 1 });
  const ruleColor = "#808080";
  const rule = () => new BoxRenderable(renderer, {
    flexBasis: 0, flexGrow: 1, height: 1, border: ["top"], borderColor: ruleColor,
  });
  row.add(rule());
  row.add(new TextRenderable(renderer, {
    content: ` ${shortMonth.format(date)} ${day}${suffix}${year} `,
    fg: "#b8b8b8", bg: "#444444", height: 1, selectable: false,
  }));
  row.add(rule());
  return row;
}
function renderMessages() {
  clearMessages();
  if (!currentMessages.length) { showMessageStatus("No messages yet."); return; }
  renderMessageList(currentMessages, messages);
}
const messageActionColors = { background: "#272735FF", hover: "#505064FF", foreground: "#9ccfd8" };
function renderMessageList(items: Message[], messages: BoxRenderable, inThread = false) {
  let previousDay: string | undefined;
  const currentYear = new Date().getFullYear();
  for (const message of items) {
    const timestamp = new Date(Number(message.ts) * 1000);
    const day = timestamp.toDateString();
    if (day !== previousDay && Number.isFinite(timestamp.getTime())) {
      messages.add(dateDivider(timestamp, currentYear));
      previousDay = day;
    }
    const name = displayText(message.username || chat.users.get(message.user ?? "") || message.bot_profile?.name || message.user || message.bot_id || "Slack", chat.users);
    const time = timestamp.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const images = messageImages(message);
    const imageLabels = new Set(images.map(image => image.label));
    const files = message.files?.filter(file => !imageLabels.has(file.name || file.title || "Image"))
      .map(file => `[file: ${file.name ?? "attachment"}]`).join("\n");
    const row = new BoxRenderable(renderer, { width: "100%", flexDirection: "row", flexShrink: 0, minHeight: settings.showProfilePhotos ? 2 : 0, marginBottom: 1, columnGap: settings.showProfilePhotos ? 1 : 0 });
    let avatarColumn: BoxRenderable | undefined;
    let fallback: TextRenderable | undefined;
    if (settings.showProfilePhotos) {
      avatarColumn = new BoxRenderable(renderer, { width: 5, height: 2, flexShrink: 0 });
      const initials = name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0] ?? "").join("").toUpperCase();
      fallback = new TextRenderable(renderer, { content: initials, width: 5, height: 2, fg: "#b8b8b8", bg: "#403d52", selectable: false });
      avatarColumn.add(fallback);
      row.add(avatarColumn);
    }
    const textColumn = new BoxRenderable(renderer, { flexDirection: "column", flexGrow: 1, flexBasis: 0, minWidth: 0 });
    const header = new BoxRenderable(renderer, { flexDirection: "row", flexShrink: 0, flexWrap: "wrap" });
    textColumn.add(header);
    header.add(new TextRenderable(renderer, {
      wrapMode: "word", marginRight: 1,
      content: new StyledText([bg("#444444")(fg("#b8b8b8")(` ${name}  ${time} `))]),
    }));
    const isOwnMessage = !!ownUserId && message.user === ownUserId;
    if (isOwnMessage && message.text && !message.files?.some(file => file.previewBytes)) {
      header.add(button(renderer, "🖊️", () => openEdit(message, inThread), messageActionColors));
    }
    if (chat.canDelete(message)) {
      const trash = button(renderer, "✖️", () => openDelete(message, inThread), { ...messageActionColors, foreground: "#df2020" });
      trash.width = 4;
      trash.flexShrink = 0;
      header.add(trash);
    }
    textColumn.add(new TextRenderable(renderer, {
      width: "100%", flexShrink: 0, fg: "#bebdcf", wrapMode: "word",
      content: messageContent(message, chat.users, files ? `\n${files}` : ""),
    }));
    for (const source of images) {
      const label = new TextRenderable(renderer, {
        content: "Loading image…",
        fg: "#908caa", width: "100%", flexShrink: 0, wrapMode: "word",
      });
      textColumn.add(label);
      let aspect = 1;
      const image = new ImageRenderable(renderer, {
        width: "100%", maxWidth: 60, height: 8, flexShrink: 0, fit: "fit",
        onLoad: loaded => {
          if (closed || row.isDestroyed) return;
          aspect = loaded.height / Math.max(1, loaded.width);
          resizeImage();
          label.visible = false;
        },
        onError: () => {
          if (closed || row.isDestroyed) return;
          image.visible = false;
          label.visible = true;
          label.content = `[image: ${displayText(source.label, chat.users)}] Preview unavailable`;
        },
      });
      function resizeImage() {
        const height = Math.max(2, Math.min(12, Math.ceil(image.width * aspect / 2)));
        if (image.height !== height) image.height = height;
      }
      image.on("resize", resizeImage);
      textColumn.add(image);
      void messageImageCache.get(source).then(bytes => {
        if (!closed && !row.isDestroyed) image.source = bytes;
      }).catch(error => {
        if (closed || row.isDestroyed) return;
        image.visible = false;
        label.content = `[image: ${displayText(source.label, chat.users)}] ${displayText(String(error), chat.users)}`;
      });
    }
    if (demo || !message.files?.some(file => file.previewBytes)) {
      const reactions = new BoxRenderable(renderer, { flexDirection: "row", flexWrap: "wrap", flexShrink: 0, columnGap: 1 });
      const notice = new TextRenderable(renderer, { visible: false, width: "100%", flexShrink: 0, fg: "#f6c177", wrapMode: "word" });
      for (const reaction of message.reactions ?? []) {
        const mine = !!ownUserId && !!reaction.users?.includes(ownUserId);
        const label = `${reactionIcon(reaction.name)} ${reaction.count}${mine ? " ✓" : ""}`;
        reactions.add(button(renderer, label, () => { void react(message, reaction.name, !mine, notice, inThread); },
          { background: "#272735FF", hover: "#505064FF", foreground: "#bebdcf" }));
      }
      const picker = new BoxRenderable(renderer, {
        flexDirection: "row", width: 2, height: 1, flexShrink: 0, overflow: "visible",
      });
      reactions.add(picker);
      picker.add(new ImageRenderable(renderer, {
        source: reactionPickerIcon, width: 2, height: 1, flexShrink: 0, fit: "fit",
        onMouseDown(event) {
          if (event.button !== 0) return;
          event.stopPropagation();
          toggleReactionPalette(message, picker, notice, inThread);
        },
      }));
      if (!inThread) {
        reactions.add(button(renderer, threadLabel(message), () => openThread(message), messageActionColors));
      }
      textColumn.add(reactions);
      textColumn.add(notice);
    }
    row.add(textColumn);
    messages.add(row);
    const profilePhoto = chat.avatars.get(message.user ?? "");
    const url = isOwnMessage ? profilePhoto
      : message.icons?.image_48 || message.bot_profile?.icons?.image_72 || message.bot_profile?.icons?.image_48 || profilePhoto;
    if (url && avatarColumn && fallback) {
      const avatarTarget = avatarColumn;
      const initialsFallback = fallback;
      void avatarCache.get(url).then(bytes => {
        if (!bytes || closed || row.isDestroyed) return;
        const avatar = new ImageRenderable(renderer, {
          width: 5, height: 2, position: "absolute", top: 0, left: 0, fit: "fit",
          onLoad: () => { if (!closed && !row.isDestroyed) initialsFallback.visible = false; },
          onError: () => { if (!closed && !row.isDestroyed) initialsFallback.visible = true; },
        });
        avatarTarget.add(avatar);
        avatar.source = bytes;
      });
    }
    if (inThread && message.ts === thread.rootTs) {
      messages.add(new TextRenderable(renderer, {
        content: "─ Replies ─", fg: "#908caa", height: 1, flexShrink: 0, selectable: false,
      }));
    }
  }
}
async function load(channel: Channel) {
  if (closed) return;
  if (sending) { report("Wait for the current send to finish."); return; }
  if (selected) drafts.set(selected.id, mentions.serialize());
  pasteGeneration++;
  const changedChannel = selected?.id !== channel.id;
  if (changedChannel) thread.close();
  selected = channel;
  menu.activeChannelId = channel.id;
  if (changedChannel) {
    restoreDraft(composer, drafts.get(channel.id) ?? "");
    mentions.restoreLabels();
  }
  updateAttachment();
  if (changedChannel) setComposerExpanded(composer.plainText.includes("\n"));
  updateHeading(channel);
  composer.placeholder = `Message ${channelName(channel, chat.users).replace(/^[#@🔒]\s+/u, "")}`;
  currentMessages = [];
  showMessageStatus("Loading…");
  const request = ++generation;
  const revision = liveRevision;
  loadingHistory = true;
  liveDirty = false;
  report("Loading recent messages…");
  try {
    const result = await chat.history(channel.id);
    if (closed || request !== generation) return;
    currentMessages = eventsSince(result, channel.id, revision);
    readLocally(channel, currentMessages);
    renderMessages();
    scroll.scrollTo(Infinity);
    report(`${currentMessages.length} recent messages · ${live ? "Live events enabled" : `Ctrl+R to refresh · ${setupCommand} to finish live setup`}`);
    try { lastOpened?.save(channel.id); }
    catch (error) { report(`Could not remember conversation: ${String(error)}`); }
    const latest = currentMessages.reduce<string | undefined>((cursor, message) => laterTimestamp(cursor, message.ts), undefined);
    if (latest) {
      try {
        await chat.markRead(channel.id, latest);
      } catch (error) {
        if (closed || request !== generation) return;
        const scope = channel.is_im ? "im:write" : channel.is_mpim ? "mpim:write"
          : channel.is_private ? "groups:write" : "channels:write";
        report(String(error).includes("missing_scope")
          ? `Read locally only: add ${scope} to User Token Scopes and reauthorize your Slack app. Ctrl+R to retry.`
          : `Messages loaded, but Slack read update failed: ${String(error)} · Ctrl+R to retry`);
      }
    }
  } catch (error) {
    if (closed || request !== generation) return;
    showMessageStatus("Unable to load history. Ctrl+R to retry.");
    report(String(error));
  } finally {
    if (request === generation) loadingHistory = false;
  }
}
search.on("input", () => updateSidebar());
menu.on(SelectRenderableEvents.ITEM_SELECTED, (_index, option) => {
  if (!option?.value) return;
  void load(option.value);
  if (search.value && selected?.id === option.value.id) search.value = "";
});
async function sendMessage() {
  const text = mentions.serialize().trim();
  const image = selected ? imageDrafts.get(selected.id) : undefined;
  if ((!text && !image) || !selected || sending || readingClipboard) return;
  const channel = selected;
  const original = composer.plainText;
  const request = ++generation; // A pending history response must not overwrite this send.
  loadingHistory = false;
  sending = true;
  report(image ? "Uploading image and sending caption…" : "Sending…");
  try {
    const message = await chat.send(channel.id, text, image);
    if (closed) return;
    if (request === generation) {
      currentMessages = applyLiveEvent(currentMessages, { ...message, type: "message" });
      readLocally(channel, currentMessages);
      renderMessages();
      scroll.scrollTo(Infinity);
    }
    if (composer.plainText === original) {
      restoreDraft(composer, "");
      setComposerExpanded(false);
    }
    drafts.set(channel.id, mentions.serialize());
    if (imageDrafts.get(channel.id) === image) imageDrafts.delete(channel.id);
    updateAttachment();
    report(live ? "Sent" : "Sent · Ctrl+R to fetch incoming messages");
    if (live && image) scheduleLiveResync();
  } catch (error) {
    report(String(error).includes("missing_scope")
      ? "Image upload needs files:write under User Token Scopes. Add it in Slack app settings and reinstall/reauthorize. Draft kept."
      : `${String(error)} · Draft kept; check Slack before retrying if delivery is uncertain.`);
  } finally { sending = false; }
}
let reloading = false;
async function reloadApp() {
  if (reloading) return;
  if (sending || savingEdit || thread.sending) { report("Wait for the current send or edit to finish before reloading."); return; }
  reloading = true;
  closed = true;
  const connection = live;
  live = undefined;
  await connection?.stop().catch(() => {});
  renderer.destroy();
  await renderer.closed;
  process.exit(RELOAD_EXIT_CODE);
}
renderer.keyInput.on("keypress", key => {
  if (deleteTarget) {
    key.preventDefault();
    if (key.name === "escape" || key.name === "n") closeDelete();
    else if (key.name === "y" && !key.ctrl && !key.meta) void confirmDelete();
    return;
  }
  if (key.shift && key.name === "f5") {
    key.preventDefault();
    void reloadApp();
    return;
  }
  if (reactionKey?.(key.name)) { key.preventDefault(); return; }
  if (reactionPalette) closeReactionPalette();
  if (!editing && !settingsOpen && !helpOpen && mentions.key(key)) return;
  if (editing) {
    if (savingEdit) { key.preventDefault(); return; }
    if (key.ctrl && key.name === "s") { key.preventDefault(); void saveEdit(); }
    else if (key.name === "escape") { key.preventDefault(); cancelEdit(); }
    return;
  }
  if (key.name === "f1") {
    key.preventDefault();
    if (helpOpen) closeHelp(); else openHelp();
    return;
  }
  if (key.name === "f2") {
    key.preventDefault();
    if (helpOpen) closeHelp();
    if (settingsOpen) closeSettings(); else openSettings();
    return;
  }
  if (helpOpen) {
    key.preventDefault();
    if (key.name === "escape") closeHelp();
    else if (key.name === "up" || key.name === "down") help.scroll.scrollBy(key.name === "up" ? -1 : 1);
    else if (key.name === "pageup" || key.name === "pagedown") help.scroll.scrollBy(key.name === "pageup" ? -1 : 1, "viewport");
    else if (key.name === "home") help.scroll.scrollTo(0);
    else if (key.name === "end") help.scroll.scrollTo(Infinity);
    return;
  }
  if (settingsOpen) {
    key.preventDefault();
    if (key.name === "escape") closeSettings();
    else if (["space", "return", "enter"].includes(key.name)) void toggleProfilePhotos();
    return;
  }
  if (thread.handleKey(key)) return;
  if (menu.focused && key.name === "space" && !key.ctrl && !key.meta && !key.super && !key.hyper) {
    key.preventDefault();
    menu.selectCurrent();
  } else if (menu.focused && key.sequence === "/") {
    key.preventDefault();
    search.focus();
  } else if ((search.focused || (menu.focused && search.value)) && key.name === "escape") {
    key.preventDefault();
    search.value = "";
    menu.focus();
  } else if (search.focused && ["up", "down", "return", "enter"].includes(key.name)) {
    key.preventDefault();
    if (key.name === "up") menu.moveUp(1);
    else if (key.name === "down") menu.moveDown(1);
    else if (menu.getSelectedOption()) { menu.focus(); menu.selectCurrent(); }
  } else if ((composer.focused || thread.composer.focused) && key.ctrl && key.name === "v") {
    key.preventDefault();
    void pasteClipboard();
  } else if (key.ctrl && key.name === "g") {
    key.preventDefault();
    if (thread.composer.focused) thread.attach(undefined); else removeImage();
  } else if (composer.focused && key.shift && (key.name === "return" || key.name === "enter")) {
    key.preventDefault();
    setComposerExpanded(true);
    composer.newLine();
  } else if (key.name === "escape" && composerExpanded) {
    key.preventDefault();
    setComposerExpanded(false);
  } else if (key.name === "tab") {
    key.preventDefault();
    if (thread.composer.focused) menu.focus();
    else if (composer.focused && thread.open) thread.composer.focus();
    else if (composer.focused) menu.focus();
    else if (threadNarrow) thread.composer.focus();
    else composer.focus();
  } else if (key.ctrl && key.name === "d") {
    key.preventDefault();
    switchSidebar(!showDMs);
  } else if (showDMs && (menu.focused || search.focused) && key.ctrl && key.name === "b") {
    key.preventDefault();
    toggleBotFilter();
  } else if (key.ctrl && key.name === "l") {
    key.preventDefault();
    showAll = !showAll;
    updateSidebar();
    menu.focus();
  } else if (key.ctrl && key.name === "r") {
    key.preventDefault();
    if (thread.open) void thread.refresh();
    if (selected && !thread.composer.focused) void load(selected);
    void refreshUnread();
    void refreshPresence();
  } else if (!composerExpanded && (key.name === "pageup" || key.name === "pagedown")) {
    key.preventDefault();
    (thread.composer.focused ? thread.scroll : scroll).scrollBy(key.name === "pageup" ? -10 : 10);
  }
});
menu.focus();
try {
  const identity = await chat.connect();
  ownUserId = identity.user_id;
  const channels = await chat.channels();
  if (!closed) {
    title.content = ` slack-tui · ${identity.team} · ${identity.user}${demo ? " · DEMO" : ""}`;
    channels.sort((a, b) => Number(!!a.is_im) - Number(!!b.is_im) || channelName(a, chat.users).localeCompare(channelName(b, chat.users)));
    allChannels = channels;
    if (!demo && credentials?.appToken) {
      live = connectLive(credentials.appToken, identity.team_id, identity.user_id, {
        event: receiveLive,
        state(state) {
          if (closed) return;
          title.content = ` slack-tui · ${identity.team} · ${identity.user} · ${state === "live" ? "LIVE" : state}`;
          if (state === "live") {
            scheduleLiveResync();
            if (thread.open) void thread.refresh();
            void refreshUnread();
          } else if (state === "offline") {
            report("Live connection offline. Check Socket Mode/app token; Ctrl+R still works.");
          }
        },
      });
    } else if (!demo) {
      title.content = ` slack-tui · ${identity.team} · ${identity.user} · manual refresh`;
    }
    lastOpened = lastConversation(identity.team_id, identity.user_id);
    savedBotFilter = dmBotFilter(identity.team_id, identity.user_id);
    try { hideBots = savedBotFilter.read(); }
    catch (error) { report(`Could not restore DM filter: ${String(error)}`); }
    let previousId: string | undefined;
    try { previousId = lastOpened.read(); }
    catch (error) { report(`Could not restore conversation: ${String(error)}`); }
    const previous = channels.find(channel => channel.id === previousId);
    showDMs = previous ? !!previous.is_im : channels.length > 0 && channels.every(channel => channel.is_im);
    updateSidebar(previous?.id);
    void refreshUnread();
    void refreshPresence();
    const first = menu.getSelectedOption()?.value as Channel | undefined;
    if (first) await load(first);
    else if (channels.length) report("No active conversations here · Ctrl+L: show all · Ctrl+D: DMs/channels");
    else report("No conversations found for this user.");
  }
} catch (error) {
  const hint = String(error).includes("invalid_refresh_token") && credentials?.appId && credentials.clientId
    ? `Run ${setupCommand} --reauth PORT · Find PORT at https://api.slack.com/apps/${credentials.appId}/oauth → Redirect URLs`
    : "Check token/scopes, then restart.";
  report(`${String(error)} · ${hint}`);
}
