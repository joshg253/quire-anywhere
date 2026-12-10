import {ApiDataService} from "../../modules/api.data.service.js";
import {LoginDataService} from "../../modules/login.data.service.js";
import {StorageService} from "../../modules/storage.service.js";
import {ChromeService} from "../../modules/chrome.service.js";
import {StorageConstants} from "../../modules/storage.constants.js";
import {ChromeConstants} from "../../modules/chrome.constants.js";
import {UpdateService} from "../../modules/update.service.js";
import {collectLinks} from "../../modules/links.collector.js";

const REFRESH_ALARM = "refreshToken";
const REFRESH_RETRY_MINUTES = 1;

function onLoginRequestedHandler(request, sender, sendResponse) {
  if (request?.login) {
    new LoginDataService().askQuireToGrantAccess()
        .then(result => sendResponse({loginError: result === true ? "" : result}))
        .catch(error => sendResponse({loginError: error.message || "Quire sign-in failed."}));
    return true;
  }
}

// Collects the page's (or selection's) links and hands them to the dialog through session storage. activeTab, granted by the menu click,
// allows the injection.
async function openLinksDialog(tab, selectionOnly) {
  let links = [];
  try {
    const [injection] = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: collectLinks, args: [selectionOnly]});
    links = injection?.result ?? [];
  } catch (e) {
    console.warn("Could not collect links", e);
  }
  const id = crypto.randomUUID();
  await chrome.storage.session.set({
    [StorageConstants.SESSION.PENDING_LINKS + id]: {pageUrl: tab.url, pageTitle: tab.title, links, selectedByDefault: selectionOnly},
  });
  chrome.windows.create({url: chrome.runtime.getURL(`/views/links/links.html?id=${id}`), type: "popup", width: 760, height: 720});
}

// Runs `action` once the user is logged in and has a default project; otherwise starts the login or opens Settings instead.
function whenQuireReady(action) {
  const loginDataService = new LoginDataService();
  loginDataService.isLoggedIn(async function(loggedIn) {
    if (!loggedIn) {
      // ignores what the state was and attempts a new one
      void loginDataService.askQuireToGrantAccess();
      return;
    }
    const org = await StorageService.readLocal(StorageConstants.SETTINGS.DEFAULT_ORG_ID);
    const proj = await StorageService.readLocal(StorageConstants.SETTINGS.DEFAULT_PROJ_ID);
    if (!(org && proj)) {
      chrome.tabs.create({url: chrome.runtime.getURL('/views/settings/settings.html')});
      return;
    }
    action();
  });
}

// Keyboard shortcuts (manifest "commands"; rebindable at chrome://extensions/shortcuts). Invoking one grants activeTab, like a menu click.
// Unlike the context menu, commands also fire on pages we can't read (chrome://, the Web Store, extension pages), where activeTab gives no URL.
async function onCommandHandler(command, commandTab) {
  // The tab argument is optional in Chrome's docs; fall back to the active tab
  const tab = commandTab ?? (await chrome.tabs.query({active: true, currentWindow: true}))[0];
  if (!/^(https?|file):/.test(tab?.url ?? "")) {
    chrome.notifications.create({type: "basic", title: "Quire Anywhere", message: "This page can't be added to Quire.",
      iconUrl: "/images/quire-anywhere-128-opaque.png", silent: true});
    return;
  }
  whenQuireReady(() => {
    if (command === ChromeConstants.COMMANDS.ADD_PAGE) {
      ApiDataService.addPageTask(tab);
    } else if (command === ChromeConstants.COMMANDS.ADD_LINKS) {
      openLinksDialog(tab, false);
    }
  });
}

function onContextMenuClickedHandler(info, tab) {
  whenQuireReady(async function() {
    const contextMenuEntries = JSON.parse(await StorageService.readLocal(StorageConstants.CONFIG.CONTEXT_MENU_IDS));
    console.log("-------------INFO----------------");
    console.log("contextMenuEntries: ", contextMenuEntries);
    console.log("info: ", info);
    console.log("tab: ", tab);
    switch (info.menuItemId) {
      case ChromeConstants.LINKS_MENUS.PAGE.id:
      case ChromeConstants.LINKS_MENUS.SELECTION.id:
        openLinksDialog(tab, info.menuItemId === ChromeConstants.LINKS_MENUS.SELECTION.id);
        break;
      case contextMenuEntries[ChromeConstants.CONTEXT_MENU_TYPES.PAGE]:
        ApiDataService.addPageTask(tab);
        break;
      case contextMenuEntries[ChromeConstants.CONTEXT_MENU_TYPES.SELECTION]:
        ApiDataService.addSelectionTask(info, tab);
        break;
      case contextMenuEntries[ChromeConstants.CONTEXT_MENU_TYPES.LINK]:
        ApiDataService.addLinkTask(info, tab);
        break;
    }
    console.log("---------------------------------");
  });
}

// Runs on install and browser startup. Listeners are not registered here: a service worker must register them at load.
async function setup() {
  console.log(">> Quire anywhere extension installed correctly!");
  await UpdateService.updateLocalStorage();
  // alarms may not survive a browser restart
  scheduleTokenRefresh(await StorageService.readLocal(StorageConstants.QUIRE.EXPIRES_IN_DATE));
  ChromeService.registerContextMenuItems();
}

// Refreshes the token when it expires. Called with the new expiry date whenever it changes (undefined on logout).
function scheduleTokenRefresh(expiresInDate) {
  const when = expiresInDate ? new Date(expiresInDate).getTime() : NaN;
  if (Number.isNaN(when)) {
    chrome.alarms.clear(REFRESH_ALARM);
  } else {
    console.log(">>> Scheduling token refresh for", expiresInDate);
    chrome.alarms.create(REFRESH_ALARM, {when});
  }
}

function onAlarmHandler(alarm) {
  if (alarm.name === REFRESH_ALARM) {
    new LoginDataService().attemptRefreshToken(async function (loggedIn) {
      // no refresh token means logged out: nothing to retry
      if (!loggedIn && await StorageService.readLocal(StorageConstants.QUIRE.REFRESH_TOKEN)) {
        console.log(">> ERROR: Could not refresh token, retrying...");
        chrome.alarms.create(REFRESH_ALARM, {delayInMinutes: REFRESH_RETRY_MINUTES});
      }
    });
  }
}

// All listeners are registered at load (required for MV3 service workers)
chrome.contextMenus.onClicked.addListener(onContextMenuClickedHandler);
chrome.commands.onCommand.addListener(onCommandHandler);
chrome.runtime.onMessage.addListener(onLoginRequestedHandler);
chrome.runtime.onInstalled.addListener(setup);
chrome.runtime.onStartup.addListener(setup);
chrome.alarms.onAlarm.addListener(onAlarmHandler);
ChromeService.registerStorageListener(scheduleTokenRefresh, StorageConstants.QUIRE.EXPIRES_IN_DATE);
ChromeService.registerContentOnMessageListeners();
ChromeService.registerNotificationListeners();
