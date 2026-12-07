// static/js/maintenance.js — PERSON 3
// Small "progressive enhancement" helpers. Every page still WORKS without
// JavaScript (the server validates everything); JS only makes it nicer.

document.addEventListener("DOMContentLoaded", () => {
  setupApartmentTheme();
  setupPhotoPreview();
  setupAutoSubmitFilters();
  setupClickableRows();
  setupConfirmButtons();
  setupBillCalculator();
  setupMockPayment();
  setupStatusForm();
  setupDialogs();
  setupCommunityStats();
  setupCommunityNoticeBoard();
});

function createCommunityIcon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");

  const paths = name === "delete"
    ? ["M4 7h16", "M10 11v6", "M14 11v6", "M5 7l1 14h12l1-14", "M9 7V4h6v3"]
    : ["M12 3v12", "M7 10l5 5 5-5", "M4 19v2h16v-2"];
  for (const d of paths) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

// 1. Complaint form: preview the photo and catch bad files BEFORE uploading.
function setupPhotoPreview() {
  const input = document.getElementById("photo-input");
  if (!input) return;
  const preview = document.getElementById("photo-preview");
  const error = document.getElementById("photo-error");
  const maxBytes = Number(input.dataset.maxMb) * 1024 * 1024;
  const allowed = ["image/jpeg", "image/png", "image/webp"];

  input.addEventListener("change", () => {
    error.hidden = true;
    preview.hidden = true;
    const file = input.files[0];
    if (!file) return;

    let problem = "";
    if (!allowed.includes(file.type)) problem = "Please choose a JPG, PNG or WEBP image.";
    else if (file.size > maxBytes) problem = `That photo is ${(file.size / 1048576).toFixed(1)} MB — the limit is ${input.dataset.maxMb} MB.`;

    if (problem) {
      error.textContent = problem;
      error.hidden = false;
      input.value = "";               // clear the bad file
      return;
    }
    // URL.createObjectURL shows the local file without uploading it.
    preview.src = URL.createObjectURL(file);
    preview.hidden = false;
  });
}

// 2. Filter dropdowns submit themselves when changed.
function setupAutoSubmitFilters() {
  document.querySelectorAll(".auto-submit").forEach((el) =>
    el.addEventListener("change", () => el.form.submit())
  );
}

// 3. Click anywhere on a table row to open it.
function setupClickableRows() {
  document.querySelectorAll("tr.clickable").forEach((row) =>
    row.addEventListener("click", (e) => {
      if (e.target.closest("a, button")) return;   // let real links work normally
      window.location = row.dataset.href;
    })
  );
}

// 4. <button data-confirm="Are you sure?"> asks before submitting.
function setupConfirmButtons() {
  document.querySelectorAll("[data-confirm]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      if (!window.confirm(btn.dataset.confirm)) e.preventDefault();
    })
  );
}

// 5. Generate-bills page: live per-flat and grand totals.
function setupBillCalculator() {
  const grand = document.getElementById("grand-total");
  if (!grand) return;
  const form = grand.closest("form");
  const fmt = (n) => "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const selectAll = document.getElementById("select-all");
  selectAll.addEventListener("change", () => {
    form.querySelectorAll(".flat-check").forEach((c) => (c.checked = selectAll.checked));
    recalc();
  });

  function recalc() {
    const maint = parseFloat(form.maintenance_amount.value) || 0;
    const waterDefault = parseFloat(form.water_amount.value) || 0;
    let total = 0;
    form.querySelectorAll("tbody tr").forEach((row) => {
      const checked = row.querySelector(".flat-check").checked;
      const override = row.querySelector(".water-override").value;
      const water = override === "" ? waterDefault : parseFloat(override) || 0;
      const flatTotal = maint + water;
      row.querySelector(".flat-total").textContent = checked ? fmt(flatTotal) : "—";
      row.classList.toggle("muted", !checked);
      if (checked) total += flatTotal;
    });
    grand.textContent = fmt(total);
  }

  form.querySelectorAll(".bill-calc").forEach((el) => el.addEventListener("input", recalc));
  recalc();
}

// 6. Mock payment: show a "processing" state, disable the button so the
//    form can't be double-submitted, then let the real POST go through.
function setupMockPayment() {
  const form = document.getElementById("pay-form");
  if (!form) return;
  let submitted = false;
  form.addEventListener("submit", (e) => {
    if (submitted) { e.preventDefault(); return; }   // block double clicks
    e.preventDefault();
    submitted = true;
    document.getElementById("pay-btn").disabled = true;
    document.getElementById("processing").hidden = false;
    setTimeout(() => form.submit(), 1500);            // fake bank delay
  });
}

// 7. Complaint "Post an update" form: require proof and completion details
//    when staff choose Fixed, and the note for a progress update.
//    (The server checks the same rules — this just warns earlier.)
function setupStatusForm() {
  const form = document.getElementById("status-form");
  if (!form) return;
  const select = form.querySelector("select[name=status]");
  const note = form.querySelector("input[name=note]");
  const photo = form.querySelector("input[name=photo]");
  const hint = document.getElementById("photo-hint");
  const proofRequired = form.dataset.proofRequired === "1";

  function update() {
    const fixing = select.value === "Fixed";
    const progress = select.value === form.dataset.current;
    photo.required = fixing && proofRequired;
    hint.textContent = photo.required ? "(required: proof of fix)" : "(optional)";
    note.required = progress || (fixing && proofRequired);
    note.placeholder = progress ? "What did you do today? (required)"
      : (fixing && proofRequired ? "Describe the work completed (required)" : "What was done?");
  }
  select.addEventListener("change", update);
  update();
}

// 8. Pop-ups: <button data-open-dialog="some-id"> opens <dialog id="some-id">.
//    Closes with the ✕ button, the Esc key (built in), or a click outside it.
function setupDialogs() {
  document.querySelectorAll("[data-open-dialog]").forEach((btn) =>
    btn.addEventListener("click", () =>
      document.getElementById(btn.dataset.openDialog).showModal()
    )
  );
  document.querySelectorAll("dialog").forEach((dialog) => {
    dialog.querySelectorAll("[data-close-dialog]").forEach((b) =>
      b.addEventListener("click", () => dialog.close())
    );
    // A click on the dark backdrop lands on the <dialog> element itself.
    dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  });
}


// Community Stats: load and display visitor summaries.
function setupCommunityStats() {
  const panel = document.getElementById("admin-summary");
  if (!panel) return;

  const form = panel.querySelector("#admin-summary-filters");
  const status = panel.querySelector("#admin-summary-status");
  const results = panel.querySelector("#admin-summary-results");
  const submit = form.querySelector("button");
  const eventForm = panel.querySelector("#community-event-form");
  const stallForm = panel.querySelector("#community-stall-form");
  const dateFormat = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeZone: "UTC",
  });
  const months = Array.from({ length: 12 }, (_, month) =>
    new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" })
      .format(new Date(Date.UTC(2000, month, 1)))
  );
  let csrfToken;

  function renderMonthlyBarChart(container, rows) {
    const max = rows.reduce((highest, row) => Math.max(highest, row.value), 1);
    container.replaceChildren(...rows.map(({ label, value }) => {
      const column = document.createElement("li");
      const amount = document.createElement("strong");
      const track = document.createElement("span");
      const bar = document.createElement("span");
      const name = document.createElement("span");

      amount.textContent = value.toLocaleString("en-IN");
      amount.className = "bar-value";
      track.className = "bar-track";
      bar.className = "bar-fill";
      bar.style.height = `${value === 0 ? 0 : Math.max((value / max) * 100, 4)}%`;
      bar.setAttribute("role", "img");
      bar.setAttribute("aria-label", `${label}: ${value} visits`);
      track.appendChild(bar);
      name.textContent = label;
      name.className = "bar-label";
      column.append(amount, track, name);
      return column;
    }));
  }

  function renderEntries(container, rows, emptyMessage, formatDate, deleteEndpoint) {
    container.replaceChildren(...rows.map(entry => {
      const article = document.createElement("article");
      const header = document.createElement("div");
      const meta = document.createElement("div");
      const actions = document.createElement("div");
      const title = document.createElement("h3");
      const time = document.createElement("time");
      const details = document.createElement("p");

      article.className = "community-entry";
      header.className = "community-post-header";
      meta.className = "community-post-meta";
      actions.className = "community-post-actions";
      title.textContent = entry.title;
      time.textContent = formatDate(entry);
      details.textContent = entry.details;
      if (deleteEndpoint && csrfToken) {
        const remove = document.createElement("button");
        remove.className = "btn small community-icon-button";
        remove.type = "button";
        remove.setAttribute("aria-label", `Delete ${entry.title}`);
        remove.title = "Delete community post";
        remove.append(createCommunityIcon("delete"));
        remove.addEventListener("click", () => {
          deleteCommunityEntry(`${deleteEndpoint}/${entry.id}`, remove, entry.title);
        });
        actions.append(remove);
      }
      meta.append(title, time);
      header.append(meta);
      if (actions.childElementCount) header.append(actions);
      article.append(header, details);
      return article;
    }));
    emptyMessage.hidden = rows.length > 0;
  }

  function formatDay(day) {
    return dateFormat.format(new Date(`${day}T00:00:00Z`));
  }

  async function deleteCommunityEntry(endpoint, button, title) {
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return;
    button.disabled = true;
    status.textContent = "Deleting post…";
    try {
      const response = await fetch(endpoint, {
        method: "DELETE",
        headers: { "X-CSRF-Token": csrfToken },
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || response.redirected) {
        throw new Error(result.error || "Could not delete this post. Check your sign-in and try again.");
      }
      await loadSummary(new FormData(form));
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  }

  async function submitCommunityEntry(entryForm, endpoint, message) {
    entryForm.addEventListener("submit", async event => {
      event.preventDefault();
      const button = entryForm.querySelector("button");
      button.disabled = true;
      message.hidden = false;
      message.textContent = "Saving…";
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "X-CSRF-Token": csrfToken },
          body: new FormData(entryForm),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || response.redirected) {
          throw new Error(result.error || "Could not save this entry. Check your sign-in and try again.");
        }
        entryForm.reset();
        message.textContent = "Saved.";
        await loadSummary(new FormData(form));
      } catch (error) {
        message.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    });
  }

  async function loadSummary(filters) {
    const endpoint = new URL(panel.dataset.endpoint, document.baseURI);
    endpoint.search = new URLSearchParams(filters).toString();
    submit.disabled = true;
    results.hidden = true;
    status.textContent = "Loading summary…";
    try {
      const response = await fetch(endpoint);
      if (!response.ok || response.redirected) {
        throw new Error("Could not load the summary. Check that you are signed in and try again.");
      }

      const summary = await response.json();
      csrfToken = summary.csrf_token;
      form.elements.day.value = summary.day;
      form.elements.year.value = summary.year;
      panel.querySelector("#admin-summary-day").textContent = summary.day;
      panel.querySelector("#admin-summary-count").textContent = summary.daily_count;
      panel.querySelector("#admin-summary-year").textContent = summary.year;
      renderMonthlyBarChart(panel.querySelector("#admin-summary-months"),
        months.map((label, i) => ({ label, value: summary.monthly_counts[i] })),
      );
      const collectionList = panel.querySelector("#community-collections-list");
      if (collectionList) {
        const amounts = summary.collections;
        const max = Math.max(1, ...amounts.map(item => item.amount_paise));
        const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
        collectionList.replaceChildren(...amounts.map(item => {
          const row = document.createElement("li");
          const meter = document.createElement("meter");
          meter.max = max;
          meter.value = item.amount_paise;
          meter.setAttribute("aria-label", item.purpose);
          row.append(item.purpose, " ", meter, " ", currency.format(item.amount_paise / 100));
          return row;
        }));
        panel.querySelector("#community-collections-empty").hidden = amounts.length > 0;
      }
      renderEntries(
        panel.querySelector("#community-events-list"),
        summary.events,
        panel.querySelector("#community-events-empty"),
        event => `Conducted ${formatDay(event.event_date)}`,
        summary.can_manage ? panel.dataset.eventsEndpoint : null,
      );
      renderEntries(
        panel.querySelector("#available-stalls-list"),
        summary.available_stalls,
        panel.querySelector("#available-stalls-empty"),
        stall => `Available ${formatDay(stall.start_date)} - ${formatDay(stall.end_date)}`,
        summary.can_manage ? panel.dataset.stallsEndpoint : null,
      );
      renderEntries(
        panel.querySelector("#upcoming-stalls-list"),
        summary.upcoming_stalls,
        panel.querySelector("#upcoming-stalls-empty"),
        stall => `Available ${formatDay(stall.start_date)} - ${formatDay(stall.end_date)}`,
        summary.can_manage ? panel.dataset.stallsEndpoint : null,
      );
      results.hidden = false;
      status.textContent = "";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    loadSummary(new FormData(form));
  });

  if (eventForm) {
    submitCommunityEntry(
      eventForm,
      new URL(panel.dataset.eventsEndpoint, document.baseURI),
      panel.querySelector("#community-event-status"),
    );
  }
  if (stallForm) {
    submitCommunityEntry(
      stallForm,
      new URL(panel.dataset.stallsEndpoint, document.baseURI),
      panel.querySelector("#community-stall-status"),
    );
  }
  loadSummary([]);
}

function setupCommunityNoticeBoard() {
  const board = document.getElementById("community-notice-board");
  if (!board) return;

  const endpoint = new URL(board.dataset.endpoint, document.baseURI);
  const form = board.querySelector("#notice-form");
  const composer = board.querySelector("#notice-composer");
  const feed = board.querySelector("#notice-feed");
  const feedStatus = board.querySelector("#notice-feed-status");
  const publishStatus = board.querySelector("#notice-publish-status");
  const older = board.querySelector("#notice-older");
  const publish = form.querySelector("button");
  const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });
  let csrfToken;
  let canManage = false;
  let before;
  let requestNumber = 0;

  function renderAnnouncement(notice) {
    const article = document.createElement("article");
    article.className = "panel notice-post";
    const header = document.createElement("div");
    header.className = "community-post-header";
    const meta = document.createElement("div");
    meta.className = "community-post-meta";
    const title = document.createElement("h3");
    title.textContent = notice.title;
    const date = document.createElement("time");
    date.dateTime = notice.published_at;
    date.textContent = dateFormat.format(new Date(notice.published_at));
    const message = document.createElement("p");
    message.className = "notice-message";
    message.textContent = notice.message;
    meta.append(title, date);
    header.append(meta);

    const actions = document.createElement("div");
    actions.className = "community-post-actions";
    for (const attachment of notice.attachments) {
      const download = document.createElement("a");
      download.className = "btn small community-icon-button notice-download";
      download.href = attachment.url;
      download.download = attachment.name;
      download.setAttribute("aria-label", `Download ${attachment.name}`);
      download.title = `Download ${attachment.name}`;
      download.append(createCommunityIcon("download"));
      actions.append(download);
    }
    if (canManage) {
      const remove = document.createElement("button");
      remove.className = "btn small community-icon-button";
      remove.type = "button";
      remove.setAttribute("aria-label", `Delete announcement ${notice.title}`);
      remove.title = "Delete announcement";
      remove.append(createCommunityIcon("delete"));
      remove.addEventListener("click", () => deleteAnnouncement(notice, remove));
      actions.append(remove);
    }
    if (actions.childElementCount) header.append(actions);
    article.append(header, message);

    for (const attachment of notice.attachments) {
      const attachmentItem = document.createElement("div");
      attachmentItem.className = "notice-attachment";
      if (attachment.preview) {
        const image = document.createElement("img");
        image.className = "notice-attachment-preview";
        image.src = attachment.preview;
        image.alt = `Preview of ${attachment.name}`;
        image.loading = "lazy";
        attachmentItem.append(image);
      }
      const name = document.createElement("span");
      name.className = "notice-attachment-name";
      name.textContent = attachment.name;
      attachmentItem.append(name);
      article.append(attachmentItem);
    }
    return article;
  }

  async function deleteAnnouncement(notice, button) {
    if (!window.confirm(`Delete "${notice.title}" and its attachments? This cannot be undone.`)) return;
    button.disabled = true;
    feedStatus.hidden = false;
    feedStatus.textContent = "Deleting announcement…";
    try {
      const response = await fetch(`${endpoint}/${notice.id}`, {
        method: "DELETE",
        headers: { "X-CSRF-Token": csrfToken },
      });
      const problem = await response.json().catch(() => ({}));
      if (!response.ok || response.redirected) {
        throw new Error(problem.error || "Couldn't delete the announcement. Check your sign-in and try again.");
      }
      await loadAnnouncements();
    } catch (error) {
      feedStatus.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  }

  async function loadAnnouncements(append = false) {
    const id = ++requestNumber;
    const url = new URL(endpoint);
    if (append) url.searchParams.set("before", before);
    older.disabled = true;
    feedStatus.hidden = false;
    feedStatus.textContent = "Loading announcements…";
    try {
      const response = await fetch(url);
      if (!response.ok || response.redirected) throw new Error("Couldn't load announcements. Check your sign-in and reload.");
      const data = await response.json();
      if (id !== requestNumber) return;
      csrfToken = data.csrf_token;
      canManage = data.can_publish;
      composer.hidden = !data.can_publish;
      if (!append) feed.replaceChildren();
      feed.append(...data.announcements.map(renderAnnouncement));
      before = data.before;
      older.hidden = before === null;
      feedStatus.hidden = feed.childElementCount > 0;
      feedStatus.textContent = "No announcements have been published yet.";
    } catch (error) {
      if (id === requestNumber) feedStatus.textContent = error.message;
    } finally {
      if (id === requestNumber) older.disabled = false;
    }
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (publish.disabled) return;
    publish.disabled = true;
    publishStatus.hidden = false;
    publishStatus.textContent = "Publishing…";

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "X-CSRF-Token": csrfToken },
        body: new FormData(form),
      });
      if (response.status !== 201 || response.redirected) {
        const problem = await response.json().catch(() => ({}));
        throw new Error(problem.error || "Couldn't publish the announcement. Check your sign-in and try again.");
      }
      form.reset();
      publishStatus.textContent = "Announcement published.";
      await loadAnnouncements();
    } catch (error) {
      publishStatus.textContent = error.message;
    } finally {
      publish.disabled = false;
    }
  });

  older.addEventListener("click", () => loadAnnouncements(true));
  loadAnnouncements();
}


// Shared sidebar interactions and responsive table wrappers.
function setupApartmentTheme() {
  const name = document.querySelector("[data-apartment-name-endpoint]");
  if (name) {
    fetch(name.dataset.apartmentNameEndpoint).then(response => {
      if (!response.ok || response.redirected) return null;
      return response.json();
    }).then(settings => {
      if (!settings) return;
      name.textContent = settings.name;
      document.title = document.title.replace("ABC Apartments", () => settings.name);
    }).catch(() => {});
  }

  const rail = document.querySelector(".abc-rail");
  const toggle = rail?.querySelector(".rail-toggle");

  function setRailOpen(open) {
    rail.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
  }

  if (toggle) {
    toggle.addEventListener("click", () => setRailOpen(!rail.classList.contains("is-open")));
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && rail.classList.contains("is-open")) {
        setRailOpen(false);
        toggle.focus();
      }
    });
    document.addEventListener("pointerdown", event => {
      if (!rail.contains(event.target)) setRailOpen(false);
    });
  }

  for (const table of document.querySelectorAll("main table")) {
    if (table.parentElement.classList.contains("table-wrap")) continue;
    const frame = document.createElement("div");
    frame.className = "table-wrap";
    table.before(frame);
    frame.append(table);
  }

  for (const frame of document.querySelectorAll("main .table-wrap")) {
    frame.tabIndex = 0;
    frame.setAttribute("role", "region");
    frame.setAttribute("aria-label", "Scrollable table");
  }
}
