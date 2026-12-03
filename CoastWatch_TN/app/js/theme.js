/* Theme + Auth helpers */
(function () {
  const THEME_KEY = "cw_theme";
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.style.colorScheme = theme;
    try { localStorage.setItem(THEME_KEY, theme); } catch (e) {}
    const btn = document.getElementById("themeToggle");
    if (btn) {
      btn.textContent = theme === "dark" ? "☀ Light" : "◐ Dark";
      btn.setAttribute("aria-label", theme === "dark" ? "Switch to light theme" : "Switch to dark theme");
      btn.setAttribute("aria-pressed", String(theme === "dark"));
    }
  }

  function initTheme() {
    let saved = "light";
    try {
      const stored = localStorage.getItem(THEME_KEY);
      saved = stored === "dark" || stored === "light" ? stored : "light";
    } catch (e) {}
    applyTheme(saved);
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    applyTheme(current === "dark" ? "light" : "dark");
  }

  // Accessible collapsible workspace navigation; desktop preference persists locally.
  function initSidebar() {
    const nav = document.querySelector(".main-nav");
    const header = document.querySelector(".header-main");
    if (!nav || !header || document.getElementById("cwSidebarToggle")) return;
    const shortLabels = ["HM", "SC", "MAP", "SEA", "AHP", "TOP", "CMP", "RPT"];
    [...nav.querySelectorAll("a")].forEach((a, i) => {
      a.dataset.label = a.textContent.trim();
      a.dataset.short = shortLabels[i] || a.textContent.trim().slice(0, 2).toUpperCase();
      a.title = a.dataset.label;
    });
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.id = "cwSidebarToggle";
    toggle.className = "cw-sidebar-toggle";
    toggle.innerHTML = '<span aria-hidden="true">☰</span><span class="cw-toggle-label">Collapse navigation</span>';
    toggle.setAttribute("aria-controls", "cwMainNav");
    nav.id = "cwMainNav";
    header.insertBefore(toggle, header.firstChild);
    const overlay = document.createElement("button");
    overlay.type = "button";
    overlay.className = "cw-sidebar-overlay";
    overlay.setAttribute("aria-label", "Close navigation");
    document.body.appendChild(overlay);
    let collapsed = false;
    try { collapsed = localStorage.getItem("cw_sidebar_collapsed") === "true"; } catch (e) {}
    const mobile = () => window.matchMedia("(max-width: 820px)").matches;
    function render() {
      document.documentElement.classList.toggle("cw-sidebar-collapsed", collapsed && !mobile());
      document.documentElement.classList.remove("cw-sidebar-open");
      toggle.setAttribute("aria-expanded", String(mobile() ? false : !collapsed));
      toggle.querySelector(".cw-toggle-label").textContent = mobile() ? "Open navigation" : (collapsed ? "Expand navigation" : "Collapse navigation");
      toggle.title = toggle.querySelector(".cw-toggle-label").textContent;
    }
    toggle.addEventListener("click", () => {
      if (mobile()) {
        document.documentElement.classList.toggle("cw-sidebar-open");
        toggle.setAttribute("aria-expanded", String(document.documentElement.classList.contains("cw-sidebar-open")));
      } else {
        collapsed = !collapsed;
        try { localStorage.setItem("cw_sidebar_collapsed", String(collapsed)); } catch (e) {}
        render();
      }
    });
    overlay.addEventListener("click", () => {
      document.documentElement.classList.remove("cw-sidebar-open");
      toggle.setAttribute("aria-expanded", "false");
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && document.documentElement.classList.contains("cw-sidebar-open")) {
        document.documentElement.classList.remove("cw-sidebar-open");
        toggle.setAttribute("aria-expanded", "false");
        toggle.focus();
      }
    });
    window.addEventListener("resize", render, { passive: true });
    render();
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
    highlightNav,
    initSidebar
  };

  document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    highlightNav();
    initSidebar();
    refreshAuth();
    const btn = document.getElementById("themeToggle");
    if (btn) btn.addEventListener("click", toggleTheme);
  });
})();
