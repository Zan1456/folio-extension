// Saved KRÉTA accounts (e.g. one parent login per child) and the switch between them.
// Passwords are left to the browser's password manager; the extension keeps only
// the account list (school, username, display name) in chrome.storage.local.
const accountManager = (() => {
  const KEYS = {
    accounts: "firka_accounts",
    currentId: "firka_currentAccountId",
    pendingLogin: "firka_pendingLogin",
    pendingSwitch: "firka_pendingSwitch",
    pendingPrefill: "firka_pendingPrefill",
  };
  const PENDING_TTL_MS = 5 * 60 * 1000;
  const SCHOOL_SEARCH_URL = "https://intezmenykereso.e-kreta.hu/";
  const area = chrome.storage.local;

  const read = async (key, fallback) => (await area.get(key))[key] ?? fallback;

  const isFresh = (pending) =>
    Boolean(pending) && Date.now() - pending.createdAt < PENDING_TTL_MS;

  async function readPending(key) {
    const pending = await read(key, null);
    return isFresh(pending) ? pending : null;
  }

  async function takePending(key) {
    const pending = await readPending(key);
    await area.remove(key);
    return pending;
  }

  function accountId(instituteCode, username) {
    return `${instituteCode}:${username}`.toLowerCase();
  }

  // Hostnames are lowercase; the login form's institute code may not be.
  function normalizeInstitute(instituteCode) {
    return instituteCode.trim().toLowerCase();
  }

  function schoolUrl(instituteCode) {
    return `https://${instituteCode}.e-kreta.hu`;
  }

  async function list() {
    return read(KEYS.accounts, []);
  }

  async function find(id) {
    return (await list()).find((account) => account.id === id) || null;
  }

  async function currentId() {
    return read(KEYS.currentId, null);
  }

  // Called right before the login form is posted.
  async function recordLoginAttempt({ instituteCode, username }) {
    await area.set({
      [KEYS.pendingLogin]: {
        instituteCode: normalizeInstitute(instituteCode),
        username: username.trim(),
        createdAt: Date.now(),
      },
    });
  }

  // Called on the role selector after a login. An attempt made for another
  // school belongs to a login still running in another tab, so it stays pending.
  async function confirmLogin({ subdomain, displayName, schoolName }) {
    const pending = await readPending(KEYS.pendingLogin);
    const attempt = pending?.instituteCode === subdomain ? pending : null;
    if (attempt) await area.remove(KEYS.pendingLogin);
    const accounts = await list();

    if (!attempt) {
      // Without a login of our own to go by, only an unambiguous match names the account.
      const matches = accounts.filter(
        (account) =>
          account.instituteCode === subdomain &&
          account.displayName === displayName,
      );
      await area.set({ [KEYS.currentId]: matches.length === 1 ? matches[0].id : null });
      return;
    }

    const id = accountId(attempt.instituteCode, attempt.username);
    const account = {
      id,
      instituteCode: attempt.instituteCode,
      username: attempt.username,
      displayName,
      schoolName,
    };
    const index = accounts.findIndex((existing) => existing.id === id);
    if (index === -1) {
      accounts.push(account);
    } else {
      accounts[index] = account;
    }

    await area.set({
      [KEYS.accounts]: accounts,
      [KEYS.currentId]: id,
    });
  }

  async function remove(id) {
    const accounts = (await list()).filter((account) => account.id !== id);
    await area.set({ [KEYS.accounts]: accounts });
    if ((await currentId()) === id) {
      await area.remove(KEYS.currentId);
    }
  }

  // accountId null means "log out, then pick a school for a new account".
  async function beginSwitch(id) {
    await area.set({
      [KEYS.pendingSwitch]: { accountId: id, createdAt: Date.now() },
    });
  }

  // Where the logout page should continue to, or null outside a switch. The
  // switch is consumed here, so a later logout is not redirected again; only
  // the username prefill for the target school's login page stays pending.
  async function switchDestination() {
    const pending = await takePending(KEYS.pendingSwitch);
    if (!pending) return null;
    if (pending.accountId === null) return SCHOOL_SEARCH_URL;
    const account = await find(pending.accountId);
    if (!account) return null;
    await area.set({
      [KEYS.pendingPrefill]: {
        accountId: account.id,
        instituteCode: account.instituteCode,
        createdAt: Date.now(),
      },
    });
    return schoolUrl(account.instituteCode);
  }

  // Consumed only by the login page of the school the switch is going to.
  async function takeSwitchUsername(instituteCode) {
    const prefill = await readPending(KEYS.pendingPrefill);
    if (!prefill || prefill.instituteCode !== normalizeInstitute(instituteCode)) return null;
    await area.remove(KEYS.pendingPrefill);
    return (await find(prefill.accountId))?.username ?? null;
  }

  // Dropdown entries for the header, one rendering per item class (desktop and
  // mobile menus), from a single read of the account list.
  async function menuHTML(itemClasses, logoutUrl) {
    const [accounts, current] = await Promise.all([list(), currentId()]);
    const others = accounts.filter((account) => account.id !== current);
    const t = (key) => LanguageManager.t(`accounts.${key}`);
    const icon = (name) => chrome.runtime.getURL(`icons/${name}.svg`);
    const escapeHTML = helper.escapeHTML;

    return itemClasses.map((itemClass) => {
      const items = others
        .map(
          (account) => `
          <div class="account-item">
            <button type="button" class="${itemClass} account-switch" data-folio-switch="${escapeHTML(account.id)}">
              <img src="${icon("profile")}" alt="">
              <span class="account-text">
                <span class="account-name">${escapeHTML(account.displayName || account.username)}</span>
                <span class="account-school">${escapeHTML(account.schoolName || account.instituteCode)}</span>
              </span>
            </button>
            <button type="button" class="account-remove" data-folio-remove="${escapeHTML(account.id)}" title="${escapeHTML(t("remove"))}" aria-label="${escapeHTML(t("remove"))}">
              <img src="${icon("close")}" alt="">
            </button>
          </div>`,
        )
        .join("");

      return `
        <div class="account-section" data-logout-url="${escapeHTML(logoutUrl)}">
          <div class="account-section-title">${escapeHTML(t("title"))}</div>
          ${items}
          <button type="button" class="${itemClass}" data-folio-add-account>
            <img src="${icon("plus")}" alt="">
            ${escapeHTML(t("add"))}
          </button>
        </div>`;
    });
  }

  document.addEventListener("click", async (event) => {
    const removeBtn = event.target.closest?.("[data-folio-remove]");
    if (removeBtn) {
      event.preventDefault();
      const id = removeBtn.dataset.folioRemove;
      const account = await find(id);
      const name = account?.displayName || account?.username || "";
      if (!confirm(`${name}\n${LanguageManager.t("accounts.remove_confirm")}`)) return;
      await remove(id);
      document
        .querySelectorAll(`[data-folio-remove="${CSS.escape(id)}"]`)
        .forEach((el) => el.closest(".account-item")?.remove());
      return;
    }

    const target = event.target.closest?.("[data-folio-switch], [data-folio-add-account]");
    if (!target) return;
    const { logoutUrl } = target.closest("[data-logout-url]").dataset;
    await beginSwitch(target.dataset.folioSwitch ?? null);
    window.location.href = logoutUrl;
  });

  return {
    recordLoginAttempt,
    confirmLogin,
    switchDestination,
    takeSwitchUsername,
    menuHTML,
  };
})();
