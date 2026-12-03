(() => {
  async function transformLogoutPage() {
    const switchDestination = await accountManager.switchDestination();
    if (switchDestination) {
      window.location.replace(switchDestination);
      return;
    }

    const theme =
      await storageManager.get("themePreference", null) ||
      localStorage.getItem("themePreference") ||
      "light-green";
    const instituteCode = await storageManager.get("schoolSubdomain", null);
    document.documentElement.setAttribute("data-theme", theme);

    const newHTML = `
      <div class="logout-container">
        <header class="logout-header">
          <p class="logo-text">
            <img src=${chrome.runtime.getURL("images/folio_logo.png")} alt="Folio" class="logo">
            Folio
          </p>
        </header>
    
        <div class="logout-card">
          <div class="logout-message">
            <strong>Sikeres kijelentkezés!</strong>
          </div>
          
          <div class="redirect-timer" id="automaticRedirectTimer">5</div>
          
          <a href="https://${instituteCode}.e-kreta.hu" class="btn-continue">Tovább</a>
        </div>
    
        <footer class="logout-footer">
          <a href="https://tudasbazis.ekreta.hu/pages/viewpage.action?pageId=4064926" 
             target="_blank" class="privacy-link">
            Adatkezelési tájékoztató
          </a>
        </footer>
      </div>
    `;
    helper.clearPage();
    const template = document.createElement('template');
    template.innerHTML = newHTML;
    const tempDiv = template.content;
    while (tempDiv.firstChild) {
      document.body.appendChild(tempDiv.firstChild);
    }

    const timerElement = document.getElementById("automaticRedirectTimer");
    let remainingTime = 5;

    const countdownInterval = setInterval(() => {
      remainingTime--;
      if (timerElement) {
        timerElement.textContent = remainingTime;
      }

      if (remainingTime <= 0) {
        clearInterval(countdownInterval);
        window.location.href = `https://${instituteCode}.e-kreta.hu`;
      }
    }, 1000);

    document.querySelector(".btn-continue")?.addEventListener("click", (e) => {
      e.preventDefault();
      clearInterval(countdownInterval);
      window.location.href = `https://${instituteCode}.e-kreta.hu`;
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      setTimeout(() => {
        if (typeof loadingScreen !== 'undefined') {
          loadingScreen.hide();
        }
      }, 100);
      transformLogoutPage();
    });
  } else {
    if (typeof loadingScreen !== 'undefined') {
      loadingScreen.hide();
    }
    transformLogoutPage();
  }
})();