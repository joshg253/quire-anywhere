import { ApiDataService } from "./api.data.service.js";
import { AppConfig } from "./app.config.js";
import { AppStatusKeys } from "./app.status.keys.js";
import { LoginHttpService } from "./login.http.service.js";
import { StorageConstants } from "./storage.constants.js";
import { StorageService } from "./storage.service.js";

// Refresh, sign-in exchange and logout take turns, so a late response can't restore a logged-out session or overwrite newer tokens.
// Web Locks are shared by the popup and the service worker.
function withAuthLock(action) {
  return navigator.locks.request("quire-auth", action);
}

export class LoginDataService {
  constructor() {
    this._loginHttpService = new LoginHttpService();
  }

  async handleResponse(response) {
    if (response.status === AppStatusKeys.TOKEN_SUCCESS) {
      await StorageService.saveLocal(StorageConstants.QUIRE.ACCESS_TOKEN, response.access_token);
      await StorageService.saveLocal(StorageConstants.QUIRE.REFRESH_TOKEN, response.refresh_token);
      await StorageService.saveLocal(StorageConstants.QUIRE.EXPIRES_IN, response.expires_in);
      await StorageService.saveLocal(StorageConstants.QUIRE.EXPIRES_IN_DATE,
          ApiDataService.getExpireInAsDateString(response.expires_in));
      await StorageService.saveLocal(StorageConstants.QUIRE.LOGGED_IN, true);
      return true;
    }
    return false;
  }

  async isLoggedIn(loggedInFunction) {
    const quireLoggedIn = await StorageService.readLocal(StorageConstants.QUIRE.LOGGED_IN);
    if (quireLoggedIn) {
      const expiresInDate = await StorageService.readLocal(StorageConstants.QUIRE.EXPIRES_IN_DATE);
      if (expiresInDate && new Date(expiresInDate) <= new Date()) {
        this.attemptRefreshToken(loggedInFunction);
      } else {
        loggedInFunction(quireLoggedIn);
      }
    } else {
      loggedInFunction(quireLoggedIn);
    }
  }

  async attemptRefreshToken(loggedInFunction) {
    const staleToken = await StorageService.readLocal(StorageConstants.QUIRE.ACCESS_TOKEN);
    const loggedIn = await withAuthLock(async () => {
      const refreshToken = await StorageService.readLocal(StorageConstants.QUIRE.REFRESH_TOKEN);
      if (!refreshToken) return false;
      // someone else refreshed or signed in while we waited; the refresh token may already be spent
      if (await StorageService.readLocal(StorageConstants.QUIRE.ACCESS_TOKEN) !== staleToken) return true;
      return this.handleResponse(await LoginHttpService.postRefresh(refreshToken));
    });
    loggedInFunction(loggedIn);
  }

  async logout(openQuireRevokePage) {
    await withAuthLock(() => StorageService.clearAllStorage());
    if (openQuireRevokePage) {
      chrome.tabs.create({url: AppConfig.quireAppSettingsUrl});
    }
  }

  async askQuireToGrantAccess() {
    const redirectUri = chrome.identity.getRedirectURL();
    const expectedState = this._loginHttpService.state;
    await StorageService.saveLocal(StorageConstants.QUIRE.STATE, expectedState);
    const url = this._loginHttpService.getAuthorizationUrl(redirectUri);
    try {
      const callbackUrlText = await chrome.identity.launchWebAuthFlow({
        url,
        interactive: true,
      });
      const callbackUrl = new URL(callbackUrlText);
      if (callbackUrl.searchParams.get("state") !== expectedState) return "Sign-in could not be verified. Please try again.";
      if (callbackUrl.searchParams.has("error")) return callbackUrl.searchParams.get("error_description") || callbackUrl.searchParams.get("error");
      const code = callbackUrl.searchParams.get("code");
      if (!code) return "Quire did not return an authorization code.";

      return await withAuthLock(async () => {
        const response = await LoginHttpService.postCode(code, redirectUri);
        return await this.handleResponse(response) || response.error || response.message || "Quire sign-in failed while exchanging the authorization code.";
      });
    } catch (error) {
      console.error("Quire sign-in failed:", error.message);
      // The flow only says the window was closed; ask Quire whether it had rejected our redirect URI. Never show its page as the error.
      try {
        const page = await (await fetch(url)).text();
        if (page.includes(AppConfig.redirectUriError)) return AppConfig.redirectUriError;
      } catch (fetchError) {
        console.error("Could not check the Quire sign-in page:", fetchError.message);
      }
      return error.message || "Quire sign-in failed.";
    } finally {
      await StorageService.removeLocal(StorageConstants.QUIRE.STATE);
    }
  }
}
