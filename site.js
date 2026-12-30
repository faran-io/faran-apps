(() => {
  document.documentElement.classList.add("has-js");

  const tablist = document.querySelector("[role=\"tablist\"]");
  if (!tablist) return;

  const tabs = Array.from(tablist.querySelectorAll("[role=\"tab\"]"));
  const panel = document.getElementById("catalog");
  const titlesSection = document.getElementById("titles");
  const supportSection = document.getElementById("support");
  const status = document.getElementById("filter-status");
  const cards = Array.from(document.querySelectorAll(".title-card"));
  const supportItems = Array.from(document.querySelectorAll(".support-item"));
  const labels = {
    all: ["title", "titles"],
    games: ["game", "games"],
    apps: ["app", "apps"],
    live: ["live title", "live titles"],
    support: ["support page", "support pages"]
  };

  function apply(filter) {
    const activeFilter = tabs.some((tab) => tab.dataset.filter === filter) ? filter : "all";

    tabs.forEach((tab) => {
      const selected = tab.dataset.filter === activeFilter;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });

    if (panel) panel.setAttribute("aria-labelledby", `tab-${activeFilter}`);

    const showTitles = activeFilter !== "support";
    if (titlesSection) titlesSection.hidden = !showTitles;
    if (supportSection) supportSection.hidden = activeFilter !== "all" && activeFilter !== "support";

    cards.forEach((card) => {
      const categories = (card.dataset.categories || "").split(/\s+/).filter(Boolean);
      const matches = activeFilter === "all" || categories.includes(activeFilter);
      card.hidden = !showTitles || !matches;
    });

    if (status) {
      if (activeFilter === "support") {
        const count = supportItems.length;
        const [one, many] = labels.support;
        status.textContent = `Showing ${count} ${count === 1 ? one : many}`;
      } else {
        const visible = cards.filter((card) => !card.hidden).length;
        const [one, many] = labels[activeFilter];
        status.textContent = activeFilter === "all"
          ? `Showing all ${visible} ${many}`
          : `Showing ${visible} ${visible === 1 ? one : many}`;
      }
    }

    try {
      const url = new URL(window.location.href);
      if (activeFilter === "all") url.searchParams.delete("filter");
      else url.searchParams.set("filter", activeFilter);
      window.history.replaceState(null, "", url);
    } catch (error) {
      /* URL updates are optional. */
    }
  }

  document.querySelectorAll('a[href="#support"]').forEach((link) => {
    link.addEventListener("click", () => {
      if (supportSection && supportSection.hidden) apply("support");
    });
  });

  document.querySelectorAll('a[href="#titles"]').forEach((link) => {
    link.addEventListener("click", () => {
      if (titlesSection && titlesSection.hidden) apply("all");
    });
  });

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => apply(tab.dataset.filter));
    tab.addEventListener("keydown", (event) => {
      let next = null;
      if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
      else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = tabs.length - 1;
      if (next === null) return;
      event.preventDefault();
      tabs[next].focus();
      apply(tabs[next].dataset.filter);
    });
  });

  const initial = new URLSearchParams(window.location.search).get("filter");
  apply(initial || "all");
})();
