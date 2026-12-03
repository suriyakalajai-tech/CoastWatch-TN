/* Theme + Auth helpers */
(function () {
  const THEME_KEY = "cw_theme";
  const escapeHtml = value => String(value ?? "").replace(/[&<>"\']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;","\\"":"&quot;","\'":"&#39;"}[ch]));

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(THEME_KEY, theme);
    const btn = document.getElementById("themeToggle");
    if (btn) btn.textContent = theme === "dark" ? "☀️ Light" : "🌙 Dark";
  }

  function initTheme() {
    let saved = "light";
    try { saved = localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light"; } catch (e) {}
    applyTheme(saved);
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    applyTheme(current === "dark" ? "light" : "dark");
  }

  // Auth state
  async function refreshAuth() {
    try {
      const res = await fetch("/api/me");
      const data = await res.json();
      const el = document.getElementById("authArea");
      if (!el) return data.user;
      if (data.user) {
        el.innerHTML = `
          <span class="user-chip">👤 ${escapeHtml(data.user.username)}${data.user.role === "admin" ? " (Admin)" : ""}</span>
          ${data.user.role === "admin" ? '<a href="/admin.html" class="auth-btn">Admin</a>' : ""}
          <button class="auth-btn" onclick="window.CW.logout()">Logout</button>
        `;
      } else {
        el.innerHTML = `<a href="/login.html" class="auth-btn">Login / Register</a>`;
      }
      return data.user;
    } catch (e) {
      return null;
    }
  }

  async function logout() {
    await fetch("/api/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    window.location.href = "/";
  }

  // Highlight active nav
  function highlightNav() {
    const page = location.pathname.split("/").pop() || "index.html";
    document.querySelectorAll(".main-nav a").forEach(a => {
      const href = a.getAttribute("href").replace(/^\//, "");
      if (href === page || (page === "" && href === "index.html")) {
        a.classList.add("active");
      }
    });
  }

  window.CW = {
    initTheme,
    toggleTheme,
    refreshAuth,
    logout,
    highlightNav
  };

  document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    highlightNav();
    refreshAuth();
    const btn = document.getElementById("themeToggle");
    if (btn) btn.addEventListener("click", toggleTheme);
  });
})();
