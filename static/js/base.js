document.addEventListener("DOMContentLoaded", () => {
  const normalizePath = (path) => path.replace(/\/+$/, "") || "/";
  const currentPath = normalizePath(window.location.pathname);

  document.querySelectorAll(".topbar nav a[href]").forEach((link) => {
    if (normalizePath(link.pathname) === currentPath) {
      link.setAttribute("aria-current", "page");
    }
  });
});
