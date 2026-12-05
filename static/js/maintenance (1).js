// static/js/maintenance.js — PERSON 3
// Small "progressive enhancement" helpers. Every page still WORKS without
// JavaScript (the server validates everything); JS only makes it nicer.

document.addEventListener("DOMContentLoaded", () => {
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

// 7. Complaint "Post an update" form: make the photo required when staff
//    choose Fixed, and the note required for a progress update.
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
    note.required = progress;
    note.placeholder = progress ? "What did you do today? (required)" : "What was done?";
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


// Community Stats: load and display visitor and collections summaries.
function setupCommunityStats() {
  const panel = document.getElementById("admin-summary");
  if (!panel) return;

  const form = panel.querySelector("form");
  const status = panel.querySelector("#admin-summary-status");
  const results = panel.querySelector("#admin-summary-results");
  const submit = form.querySelector("button");
  const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
  const months = Array.from({ length: 12 }, (_, month) =>
    new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" })
      .format(new Date(Date.UTC(2000, month, 1)))
  );

  function renderBars(container, rows, format) {
    const max = rows.reduce((highest, row) => Math.max(highest, Math.abs(row.value)), 1);
    container.replaceChildren(...rows.map(({ label, value }) => {
      const row = document.createElement("li");
      const name = document.createElement("span");
      const bar = document.createElement("meter");
      const amount = document.createElement("strong");
      name.textContent = label;
      bar.max = max;
      bar.value = Math.abs(value);
      bar.setAttribute("aria-hidden", "true");
      amount.textContent = format(value);
      row.append(name, bar, amount);
      return row;
    }));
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
      form.elements.day.value = summary.day;
      form.elements.year.value = summary.year;
      panel.querySelector("#admin-summary-day").textContent = summary.day;
      panel.querySelector("#admin-summary-count").textContent = summary.daily_count;
      panel.querySelector("#admin-summary-year").textContent = summary.year;
      renderBars(panel.querySelector("#admin-summary-months"),
        months.map((label, i) => ({ label, value: summary.monthly_counts[i] })),
        value => value.toLocaleString("en-IN"));
      renderBars(panel.querySelector("#admin-summary-collections"),
        summary.collections.map(row => ({ label: row.purpose, value: row.amount_paise })),
        value => rupees.format(value / 100));
      panel.querySelector("#admin-summary-empty").hidden = summary.collections.length > 0;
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
  let before;
  let requestNumber = 0;

  function renderAnnouncement(notice) {
    const article = document.createElement("article");
    article.className = "panel notice-post";
    const title = document.createElement("h3");
    title.textContent = notice.title;
    const date = document.createElement("time");
    date.dateTime = notice.published_at;
    date.textContent = dateFormat.format(new Date(notice.published_at));
    const message = document.createElement("p");
    message.className = "notice-message";
    message.textContent = notice.message;
    article.append(title, date, message);

    for (const attachment of notice.attachments) {
      const link = document.createElement("a");
      link.className = "notice-attachment";
      link.href = attachment.url;
      if (attachment.preview) {
        const image = document.createElement("img");
        image.src = attachment.preview;
        image.alt = "";
        image.loading = "lazy";
        link.append(image);
      }
      link.append(document.createTextNode(attachment.name));
      article.append(link);
    }
    return article;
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
