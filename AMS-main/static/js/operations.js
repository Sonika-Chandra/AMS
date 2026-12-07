"use strict";

async function operationsRequest(url, options) {
  const response = await fetch(url, options);
  if (response.redirected) throw new Error("Sign in again and retry.");
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "The request failed. Check your access and retry.");
  return data;
}

function setupOperationsDashboard(panel) {
  const $ = id => panel.querySelector("#" + id);
  const form = $("dashboard-date");
  const button = form.querySelector("button");
  const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
  const rupees = paise => currency.format(paise / 100);

  async function load(day) {
    const endpoint = new URL(panel.dataset.endpoint, document.baseURI);
    if (day) endpoint.searchParams.set("day", day);
    button.disabled = true;
    $("dashboard-status").textContent = "Loading dashboard…";
    try {
      const data = await operationsRequest(endpoint);
      form.elements.day.value = data.day;
      $("selected-day").textContent = data.day;
      $("visit-count").textContent = data.daily_count;
      $("bill-count").textContent = data.bill_count;
      $("billed").textContent = rupees(data.billed_paise);
      $("collected").textContent = rupees(data.collected_paise);
      $("unpaid-count").textContent = data.unpaid_flats.length;
      $("unresolved-count").textContent = data.unresolved.length;
      $("unpaid-empty").hidden = data.unpaid_flats.length > 0;
      $("complaints-empty").hidden = data.unresolved.length > 0;

      $("unpaid-rows").replaceChildren(...data.unpaid_flats.map(item => {
        const row = document.createElement("tr");
        for (const value of [item.flat, item.bills, rupees(item.amount_paise), item.oldest_due_date]) {
          row.insertCell().textContent = value;
        }
        return row;
      }));
      $("complaint-rows").replaceChildren(...data.unresolved.map(item => {
        const row = document.createElement("li");
        row.textContent = [item.flat, item.title, item.status].join(" · ");
        return row;
      }));
      const max = Math.max(1, ...data.complaint_statuses.map(item => item.count));
      $("complaint-chart").replaceChildren(...data.complaint_statuses.map(item => {
        const row = document.createElement("li");
        const meter = document.createElement("meter");
        meter.max = max;
        meter.value = item.count;
        meter.setAttribute("aria-label", item.status);
        row.append(item.status, " ", meter, " ", String(item.count));
        return row;
      }));
      $("dashboard-results").hidden = false;
      $("dashboard-status").textContent = "";
    } catch (error) {
      $("dashboard-status").textContent = error.message;
    } finally {
      button.disabled = false;
    }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!button.disabled) load(form.elements.day.value);
  });
  load();
}

async function setupOperationsGate(panel) {
  const form = panel.querySelector("#gate-walk-in");
  const submit = form.querySelector("button");
  const status = panel.querySelector("#gate-status");
  const filters = panel.querySelector("#gate-history-filter");
  const historyRows = panel.querySelector("#gate-history-rows");
  const historyStatus = panel.querySelector("#gate-history-status");
  const more = panel.querySelector("#gate-history-more");
  const endpoint = panel.dataset.endpoint;
  const formatter = new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
  });
  const dateLabel = timestamp => timestamp ? formatter.format(new Date(timestamp)) : "—";
  let csrfToken;
  let before;
  let historyRequest = 0;
  let appliedFilters = new URLSearchParams(new FormData(filters));
  let busy = false;

  function renderQueue(id, records, describe, actions) {
    const list = panel.querySelector("#" + id);
    const focusedCode = document.activeElement;
    let restoreFocus;
    const existingCodes = new Map(Array.from(list.querySelectorAll("input[data-visit-id]"),
      input => [input.dataset.visitId, input]));
    list.replaceChildren(...records.map(record => {
      const row = document.createElement("li");
      const name = document.createElement("strong");
      const detail = document.createElement("p");
      const controls = document.createElement("div");
      controls.className = "gate-actions";
      name.textContent = record.name + " · " + record.flat;
      detail.textContent = describe(record);
      if (record.photo_url) row.append(visitorPhotoLink(record.photo_url));
      if (record.passcode) {
        const pass = document.createElement("p");
        pass.textContent = "Passcode " + record.passcode + " · Expires " + dateLabel(record.pass_expires_at);
        row.append(pass);
      }
      for (const [label, url, body, message, verifyPass] of actions(record)) {
        const button = document.createElement("button");
        button.className = "btn small";
        button.type = "button";
        button.textContent = label;
        if (verifyPass) {
          const verification = document.createElement("form");
          const codeLabel = document.createElement("label");
          const code = document.createElement("input");
          code.dataset.visitId = record.id;
          const previousCode = existingCodes.get(String(record.id));
          if (previousCode?.dataset.passExpiresAt === record.pass_expires_at) {
            code.value = previousCode.value;
            if (previousCode === focusedCode) restoreFocus = code;
          }
          code.dataset.passExpiresAt = record.pass_expires_at;
          codeLabel.append("Confirm visitor passcode", code);
          code.inputMode = "numeric";
          code.pattern = "[0-9]{8}";
          code.maxLength = 8;
          code.autocomplete = "off";
          code.required = true;
          button.type = "submit";
          verification.addEventListener("submit", event => {
            event.preventDefault();
            body.set("passcode", code.value);
            save(url, body, button, message);
          });
          verification.append(codeLabel, button);
          controls.append(verification);
        } else {
          button.addEventListener("click", () => save(url, body, button, message));
          controls.append(button);
        }
      }
      row.prepend(name, detail);
      row.append(controls);
      return row;
    }));
    if (restoreFocus) {
      restoreFocus.focus({ preventScroll: true });
      restoreFocus.setSelectionRange(focusedCode.selectionStart, focusedCode.selectionEnd);
    }
    if (!records.length) {
      const empty = document.createElement("li");
      empty.textContent = "None.";
      list.append(empty);
    }
  }

  async function loadHistory(append = false) {
    const requestId = ++historyRequest;
    const url = new URL("/gate/history", document.baseURI);
    url.search = appliedFilters.toString();
    if (append && before !== null) url.searchParams.set("before", before);
    more.disabled = true;
    historyStatus.textContent = "Loading visitor history…";
    try {
      const data = await operationsRequest(url);
      if (requestId !== historyRequest) return;
      const rows = data.visits.map(visit => {
        const row = document.createElement("tr");
        for (const value of [visit.name, visit.flat, [visit.purpose, visit.category].filter(Boolean).join(" · "), visit.permission,
            dateLabel(visit.check_in_at), visit.check_out_at ? dateLabel(visit.check_out_at) : "Still inside"]) {
          row.insertCell().textContent = value;
        }
        return row;
      });
      if (append) historyRows.append(...rows);
      else historyRows.replaceChildren(...rows);
      before = data.before;
      more.hidden = before === null;
      historyStatus.textContent = historyRows.childElementCount ? "" : "No visits match these filters.";
    } catch (error) {
      if (requestId === historyRequest) historyStatus.textContent = error.message;
    } finally {
      if (requestId === historyRequest) more.disabled = false;
    }
  }

  let previousDashboard;
  let previousDecisions = new Map();

  async function loadDashboard({ notify = true } = {}) {
    const data = await operationsRequest(endpoint);
    csrfToken = data.csrf_token;
    const snapshot = JSON.stringify([data.flats, data.expected, data.inside, data.checked_in_today]);
    if (snapshot === previousDashboard) return;
    const decisions = new Map(data.expected.map(record => [record.id, record.resident_decision]));
    if (notify && previousDashboard !== undefined) {
      const changes = data.expected.filter(record =>
        ["Accepted", "Rejected"].includes(record.resident_decision)
        && previousDecisions.get(record.id) !== record.resident_decision);
      if (changes.length) {
        panel.querySelector("#gate-notification").textContent = changes.map(record =>
          record.flat + " " + record.resident_decision.toLowerCase() + " the request for " + record.name
        ).join(". ") + ".";
      }
    }
    previousDecisions = decisions;
    previousDashboard = snapshot;
    const select = form.elements.flat_id;
    const selected = select.value;
    select.replaceChildren(new Option("Choose a flat", ""));
    for (const flat of data.flats) select.add(new Option(flat.number, flat.id));
    select.value = data.flats.some(flat => String(flat.id) === selected) ? selected : "";
    submit.disabled = !data.flats.length;
    const approved = data.expected.filter(record => record.resident_decision === "Accepted").length;
    const pending = data.expected.filter(record => record.resident_decision === "Pending").length;
    for (const [id, value] of Object.entries({
      pending, approved,
      inside: data.inside.length, today: data.checked_in_today,
    })) panel.querySelector("#gate-" + id + "-count").textContent = value;

    renderQueue("gate-expected", data.expected, record => [
      record.source, record.category, record.purpose,
      record.resident_decision ? "Resident decision: " + record.resident_decision : record.permission,
      record.expected_at ? dateLabel(record.expected_at) : null,
      record.requested_at ? "Requested " + dateLabel(record.requested_at) : null,
    ].filter(Boolean).join(" · "), record => {
      if (record.resident_decision) {
        if (record.resident_decision !== "Accepted") return [];
        if (!record.passcode) {
          return [["Renew expired pass", "/gate/visitors/" + record.id + "/renew-pass",
            null, "New passcode issued."]];
        }
        return [["Check in", endpoint, new URLSearchParams({visitor_id: record.id}),
          "Visitor checked in.", true]];
      }
      return [["Request resident approval", "/gate/visitors/" + record.id + "/request-approval",
        null, "Approval requested from the flat’s resident."]];
    });
    renderQueue("gate-inside", data.inside, record => "Arrived " + dateLabel(record.check_in_at),
      record => [["Check out", "/gate/check-out/" + record.id, null, "Visitor checked out."]]);
  }

  async function save(url, body, control, message) {
    if (busy) return;
    busy = true;
    control.disabled = true;
    try {
      await operationsRequest(url, {
        method: "POST", headers: {"X-CSRF-Token": csrfToken}, body,
      });
      if (control === submit) form.reset();
      status.textContent = message;
      await Promise.all([loadDashboard(), loadHistory()]);
    } catch (error) {
      status.textContent = error.message;
      if (control === submit) submit.disabled = false;
    } finally {
      busy = false;
      if (control !== submit) control.disabled = false;
    }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!submit.disabled) save("/gate/walk-ins", new FormData(form), submit, "Approval requested from the flat’s resident.");
  });
  function applyFilters() {
    appliedFilters = new URLSearchParams(new FormData(filters));
    loadHistory();
  }
  filters.addEventListener("submit", event => {
    event.preventDefault();
    applyFilters();
  });
  filters.addEventListener("reset", () => setTimeout(applyFilters, 0));
  more.addEventListener("click", () => loadHistory(true));
  const refresh = panel.querySelector("#gate-refresh");
  refresh.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    refresh.disabled = true;
    try {
      await Promise.all([loadDashboard(), loadHistory()]);
      status.textContent = "Decisions refreshed.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      refresh.disabled = false;
      busy = false;
    }
  });

  try {
    await Promise.all([loadDashboard(), loadHistory()]);
  } catch (error) {
    status.textContent = error.message;
  }
  setInterval(async () => {
    if (busy || document.hidden) return;
    busy = true;
    try {
      await loadDashboard({ notify: true });
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
    }
  }, 3000);

}

async function setupVisitorInvite(panel) {
  const form = panel.querySelector("form");
  const button = form.querySelector("button");
  const status = panel.querySelector("[role=status]");
  const endpoint = panel.dataset.endpoint;
  try {
    const data = await operationsRequest(endpoint);
    button.disabled = false;
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (button.disabled) return;
      button.disabled = true;
      try {
        await operationsRequest(endpoint, {
          method: "POST", headers: {"X-CSRF-Token": data.csrf_token}, body: new FormData(form),
        });
        form.reset();
        status.textContent = "Visitor registered. The guard can now check them in.";
      } catch (error) {
        status.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    });
  } catch (error) {
    status.textContent = error.message;
  }
}

const dashboard = document.getElementById("operations-dashboard");
if (dashboard) setupOperationsDashboard(dashboard);
const gate = document.getElementById("operations-gate");
if (gate) setupOperationsGate(gate);
const invite = document.getElementById("operations-invite");
if (invite) setupVisitorInvite(invite);


function visitorPhotoLink(url) {
  const link = document.createElement("a");
  link.href = url;
  link.textContent = "View photo";
  link.target = "_blank";
  link.rel = "noopener";
  return link;
}

function setupVisitorApprovals(panel) {
  const status = panel.querySelector("[role=status]");
  const list = panel.querySelector("#approval-requests");
  const refresh = panel.querySelector("#approvals-refresh");
  let busy = false;
  let previousRequests;

  async function load(notify = false) {
    const data = await operationsRequest(panel.dataset.endpoint);
    const snapshot = JSON.stringify(data.requests);
    if (previousRequests === snapshot) return;
    if (notify && previousRequests !== undefined && data.requests.length) {
      status.textContent = "Visitor requests updated.";
    }
    previousRequests = snapshot;
    list.replaceChildren(...data.requests.map(record => {
      const row = document.createElement("li");
      const title = document.createElement("strong");
      title.textContent = record.name + " · " + record.flat;
      const details = document.createElement("p");
      details.textContent = [record.category, record.purpose].join(" · ");
      row.append(title, details);
      if (record.photo_url) row.append(visitorPhotoLink(record.photo_url));
      const actions = document.createElement("div");
      actions.className = "gate-actions";
      for (const [label, decision] of [["Accept", "Accepted"], ["Reject", "Rejected"]]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = label === "Accept" ? "btn primary" : "btn";
        button.textContent = label;
        button.addEventListener("click", () => run(async () => {
          await operationsRequest("/visitors/approvals/" + record.id, {
            method: "POST",
            headers: {"X-CSRF-Token": data.csrf_token},
            body: new URLSearchParams({decision}),
          });
          await load();
          status.textContent = "Visitor " + decision.toLowerCase() + ".";
        }));
        actions.append(button);
      }
      row.append(actions);
      return row;
    }));
    if (!data.requests.length) {
      const empty = document.createElement("li");
      empty.textContent = "No pending requests.";
      list.append(empty);
    }
  }

  async function run(action) {
    if (busy) return;
    busy = true;
    refresh.disabled = true;
    status.textContent = "";
    try {
      await action();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
      refresh.disabled = false;
    }
  }
  refresh.addEventListener("click", () => run(load));
  run(load);
  setInterval(async () => {
    if (busy || document.hidden) return;
    busy = true;
    try {
      await load(true);
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = false;
    }
  }, 3000);
}

const approvals = document.getElementById("visitor-approvals");
if (approvals) setupVisitorApprovals(approvals);
