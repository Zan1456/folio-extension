(() => {
  const startLogoutTimer = () => {
    let timeLeft = 45 * 60;
    const timerElement = document.getElementById("logoutTimer");

    const updateTimer = () => {
      const minutes = Math.floor(timeLeft / 60);
      const seconds = timeLeft % 60;

      if (timerElement) {
        timerElement.textContent = `${minutes}:${seconds.toString().padStart(2, "0")}`;
      }

      timeLeft <= 0 ? (window.location.href = "/Home/Logout") : timeLeft--;
    };

    updateTimer();
    return setInterval(updateTimer, 1000);
  };

  async function loadRoleselectSettings() {
    try {
      const settings = await storageManager.get("pageSettings_roleselect", {
        autoRedirect: false,
        hideSchoolInfo: true
      });
      return {
        autoRedirect: settings.autoRedirect || false,
        hideSchoolInfo: settings.hideSchoolInfo !== undefined ? settings.hideSchoolInfo : true
      };
    } catch (error) {
      console.error("Error loading roleselect settings:", error);
      return {
        autoRedirect: false,
        hideSchoolInfo: true
      };
    }
  }

  const handleRoleChange = async (role) => {
    try {
      const response = await fetch(
        "/Adminisztracio/SzerepkorValaszto/ChangeRole",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ Role: role }),
        },
      );

      const data = await response.json();
      if (data.Success) {
        window.location.assign(data.Url);
      } else {
        throw new Error("Role change failed");
      }
    } catch (error) {
      console.error("Error changing role:", error);
      alert(LanguageManager.t("roleselect.role_change_error"));
    }
  };

  // Links are recognised by their URL; roles and logout by their onclick handler.
  const LINK_ICONS = {
    DKT: "dkt",
    Eugyintezes: "messages-inactive",
    DigitalisDokumentum: "project",
  };
  const ICONS = { ...LINK_ICONS, Ellenorzo: "naplo", logout: "logout" };

  // The options differ by role (a parent has no DKT, but has e-Ügyintézés and
  // documents), so the cards mirror the original page's .Box-Item entries.
  function readRoleOptions() {
    return Array.from(document.querySelectorAll(".Box-Container .Box-Item")).map((item) => {
      const onclick = item.getAttribute("onclick") || "";
      const role = onclick.match(/changeRole\(['"]([^'"]+)['"]\)/)?.[1];
      const text = item.querySelector(".Box-Text")?.textContent.trim() || "";
      if (role) return { kind: "role", role, text };
      if (/logout\(/i.test(onclick)) return { kind: "logout", text };
      if (!item.href) return null;
      const key = Object.keys(LINK_ICONS).find((name) => item.href.includes(name));
      return { kind: "link", url: item.href, key, text };
    }).filter(Boolean);
  }

  async function rememberPageInfo(values) {
    for (const [key, value] of Object.entries(values)) {
      if ((await storageManager.get(key)) !== value) {
        await storageManager.set(key, value);
      }
    }
  }

  function optionKey(option) {
    if (option.kind === "role") return option.role;
    if (option.kind === "logout") return "logout";
    return option.key;
  }

  function optionCardHTML(option, index) {
    const key = optionKey(option);
    const known = {
      Ellenorzo: ["roleselect.student_book", "roleselect.student_description"],
      DKT: ["roleselect.dkt_title", "roleselect.dkt_description"],
      logout: ["roleselect.logout_title", "roleselect.logout_description"],
    }[key];
    const title = known ? LanguageManager.t(known[0]) : helper.escapeHTML(option.text);
    const description = known ? `<div class="role-description">${LanguageManager.t(known[1])}</div>` : "";
    const classes = ["role-card", option.kind === "logout" ? "logout-card" : ""].join(" ").trim();
    const dataRole = key === "Ellenorzo" || key === "DKT" ? ` data-role="${key}"` : "";
    const icon = chrome.runtime.getURL(`icons/${ICONS[key] || "open-link"}.svg`);
    return `
      <div class="${classes}"${dataRole} data-option="${index}" role="button" tabindex="0">
        <div class="role-icon"><img src="${icon}" alt=""></div>
        <div class="role-text">${title}${description}</div>
      </div>`;
  }

  const createHTML = (schoolCode, fullSchoolName, userName, settings, options, accountMenu) => {
    const cards = options.map((option, index) => ({ option, html: optionCardHTML(option, index) }));
    const main = cards.filter(({ option }) => optionKey(option) === "Ellenorzo");
    const side = [
      ...cards.filter(({ option }) => !["Ellenorzo", "logout"].includes(optionKey(option))),
      ...cards.filter(({ option }) => option.kind === "logout"),
    ];
    return `
    <div class="kreta-container">
      <header class="kreta-header">
        <div class="school-info">
          <p class="logo-text">
            <img src=${chrome.runtime.getURL("images/folio_logo.png")} alt="Folio" class="logo">
            Folio
          </p>
          ${!settings.hideSchoolInfo ? `<div class="school-details">
            <span>${helper.escapeHTML(schoolCode)} - ${helper.escapeHTML(fullSchoolName)}</span>
          </div>` : ''}
        </div>
        <div class="user-profile">
          <button class="user-dropdown-btn" type="button">
            <div class="user-info">
              <span class="user-name">${helper.escapeHTML(userName)}</span>
              <span class="logout-timer" id="logoutTimer">45:00</span>
            </div>
            <div class="user-avatar-icon">
              <svg viewBox="0 0 24 24"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>
            </div>
          </button>
          <div class="user-dropdown">
            ${accountMenu}
            <a href="/Home/Logout" class="dropdown-item">
              <img src="${chrome.runtime.getURL("icons/logout.svg")}" alt="">
              ${LanguageManager.t("navigation.logout")}
            </a>
          </div>
        </div>
      </header>

       <main class="role-container">
        <div class="role-grid">
          <div class="main-role">${main.map(({ html }) => html).join("")}</div>
          <div class="side-roles">${side.map(({ html }) => html).join("")}</div>
        </div>
      </main>
    </div>
  `;
  };

  const transformRoleSelectPage = async () => {
    try {
      if (document.readyState !== "complete") {
        await new Promise((resolve) =>
          window.addEventListener("load", resolve),
        );
      }
      const settings = await loadRoleselectSettings();

      const schoolName = document.querySelector(".IntezmenyNev")?.textContent.trim() || "";
      const [schoolCode, fullSchoolName] = schoolName.split(" - ");
      const schoolSubdomain = window.location.hostname.split(".")[0];
      const userName = document.querySelector(".UserName")?.textContent.trim() || "";

      const pageInfo = {};
      if (schoolCode && fullSchoolName) {
        Object.assign(pageInfo, { schoolCode, schoolName: fullSchoolName, schoolSubdomain });
      }
      if (userName) pageInfo.userName = userName;
      // A full sync write quota must not keep the user on this page.
      await rememberPageInfo(pageInfo).catch((error) =>
        console.error("Error saving school and user:", error),
      );
      if (userName) {
        await accountManager.confirmLogin({
          subdomain: schoolSubdomain,
          displayName: userName,
          schoolName: fullSchoolName || "",
        });
      }

      if (settings.autoRedirect) {
        handleRoleChange("Ellenorzo");
        return;
      }

      const options = readRoleOptions();
      if (options.length === 0) {
        loadingScreen.hide();
        return;
      }
      const [accountMenu] = await accountManager.menuHTML(["dropdown-item"], "/Home/Logout");
      helper.clearPage();
      const template = document.createElement('template');
      template.innerHTML = createHTML(
        schoolCode,
        fullSchoolName,
        userName,
        settings,
        options,
        accountMenu,
      );
      document.body.appendChild(template.content);

      const userButton = document.querySelector(".user-dropdown-btn");
      const userDropdown = document.querySelector(".user-dropdown");
      userButton.addEventListener("click", (event) => {
        event.stopPropagation();
        userDropdown.classList.toggle("show");
        userButton.classList.toggle("open");
      });
      document.addEventListener("click", (event) => {
        if (!userDropdown.contains(event.target)) {
          userDropdown.classList.remove("show");
          userButton.classList.remove("open");
        }
      });

      const timerInterval = startLogoutTimer();

      const activate = async (option) => {
        if (option.kind === "role") {
          handleRoleChange(option.role);
        } else if (option.kind === "link") {
          window.location.href = option.url;
        } else {
          clearInterval(timerInterval);
          await fetch("/Home/LogOut", { method: "POST" }).catch(() => {});
          window.location.replace("https://idp.e-kreta.hu/Account/Logout");
        }
      };

      document.querySelectorAll(".role-card[data-option]").forEach((card) => {
        const option = options[Number(card.dataset.option)];
        card.addEventListener("click", () => activate(option));
        card.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            activate(option);
          }
        });
      });
    } catch (error) {
      console.error("Error transforming page:", error);
    }
  };

  transformRoleSelectPage();
})();
