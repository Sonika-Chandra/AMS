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
    list.replaceChildren(...records.map(record => {
      const row = document.createElement("li");
      const name = document.createElement("strong");
      const detail = document.createElement("p");
      const controls = document.createElement("div");
      controls.className = "gate-actions";
      name.textContent = record.name + " · " + record.flat;
      detail.textContent = describe(record);
      for (const [label, url, body, message] of actions(record)) {
        const button = document.createElement("button");
        button.className = "btn small";
        button.type = "button";
        button.textContent = label;
        button.addEventListener("click", () => save(url, body, button, message));
        controls.append(button);
      }
      row.append(name, detail, controls);
      return row;
    }));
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
        for (const value of [visit.name, visit.flat, visit.purpose, visit.permission,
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

  async function loadDashboard() {
    const data = await operationsRequest(endpoint);
    csrfToken = data.csrf_token;
    const select = form.elements.flat_id;
    if (select.options.length === 1) {
      for (const flat of data.flats) select.add(new Option(flat.number, flat.id));
    }
    submit.disabled = !data.flats.length;
    const approved = data.expected.filter(record => record.permission === "Granted").length;
    for (const [id, value] of Object.entries({
      pending: data.expected.length - approved, approved,
      inside: data.inside.length, today: data.checked_in_today,
    })) panel.querySelector("#gate-" + id + "-count").textContent = value;

    renderQueue("gate-expected", data.expected, record => [
      record.source, record.purpose, record.permission,
      record.expected_at ? dateLabel(record.expected_at) : null,
    ].filter(Boolean).join(" · "), record => {
      if (record.permission === "Granted") {
        return [["Check in", endpoint, new URLSearchParams({visitor_id: record.id}), "Visitor checked in."]];
      }
      const url = "/gate/visitors/" + record.id + "/permission";
      return [
        ["Grant entry", url, new URLSearchParams({decision: "Granted"}), "Entry permission granted."],
        ["Deny entry", url, new URLSearchParams({decision: "Denied"}), "Entry permission denied."],
      ];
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
    } finally {
      busy = false;
      control.disabled = false;
    }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!submit.disabled) save("/gate/walk-ins", new FormData(form), submit, "Walk-in added to the permission queue.");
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

  try {
    await Promise.all([loadDashboard(), loadHistory()]);
  } catch (error) {
    status.textContent = error.message;
  }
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
