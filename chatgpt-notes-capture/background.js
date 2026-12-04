"use strict";

const STATUS_KEY = "captureStatus";
const activeJobs = new Map();
const allowed = (url) => /^https:\/\/chatgpt\.com\//i.test(url || "");

async function setStatus(patch) {
  const data = await chrome.storage.local.get(STATUS_KEY);
  await chrome.storage.local.set({[STATUS_KEY]: {...(data[STATUS_KEY] || {}), ...patch, updatedAt: new Date().toISOString()}});
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (message.type === "CAPTURE_SCREEN") {
      const tab = sender.tab;
      if (!tab || !allowed(tab.url)) throw new Error("Untrusted capture origin");
      const active = await chrome.tabs.query({active: true, lastFocusedWindow: true});
      if (!active.length || active[0].id !== tab.id || !active[0].windowId || active[0].windowId !== tab.windowId) {
        throw new Error("Keep the ChatGPT tab visible and the Chrome window focused while capturing");
      }
      return {dataUrl: await chrome.tabs.captureVisibleTab(tab.windowId, {format: "png"})};
    }
    if (message.type === "SAVE_PNG") {
      if (!sender.tab || !allowed(sender.tab.url)) throw new Error("Untrusted download origin");
      const {dataUrl, filename} = message;
      if (!/^data:image\/png;base64,/.test(dataUrl) || !/^ChatGPT_Notes\/[a-zA-Z0-9_-]+\/[0-9]+\.png$/.test(filename)) {
        throw new Error("Invalid image data or filename");
      }
      const id = await chrome.downloads.download({url: dataUrl, filename, conflictAction: "uniquify", saveAs: false});
      return {downloadId: id};
    }
    if (message.type === "SET_STATUS") {
      if (!sender.tab || !allowed(sender.tab.url)) throw new Error("Untrusted status source");
      await setStatus(message.status);
      return {ok: true};
    }
    if (message.type === "START") {
      const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
      if (!tab?.id || !allowed(tab.url)) throw new Error("Open a chatgpt.com conversation in the active tab");
      if (activeJobs.has(tab.id)) throw new Error("A capture is already running on this tab");
      await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ["segment.js", "content.js"]});
      activeJobs.set(tab.id, true);
      await setStatus({phase: "Preparing", count: 0, message: "Starting capture", tabId: tab.id});
      try {
        await chrome.tabs.sendMessage(tab.id, {type: "START_CAPTURE", settings: message.settings});
      } catch (error) {
        activeJobs.delete(tab.id);
        await setStatus({phase: "Failed", message: String(error.message || error)});
        throw error;
      }
      return {ok: true};
    }
    if (message.type === "JOB_FINISHED") {
      if (sender.tab?.id) activeJobs.delete(sender.tab.id);
      return {ok: true};
    }
    if (message.type === "CANCEL") {
      const data = await chrome.storage.local.get(STATUS_KEY);
      const tabId = data[STATUS_KEY]?.tabId;
      if (tabId) await chrome.tabs.sendMessage(tabId, {type: "CANCEL_CAPTURE"});
      return {ok: true};
    }
    throw new Error("Unknown message type");
  })().then(sendResponse).catch(error => sendResponse({error: String(error.message || error)}));
  return true;
});
