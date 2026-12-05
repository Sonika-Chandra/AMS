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
  const form = panel.querySelector("form");
  const button = form.querySelector("button");
  const status = panel.querySelector("[role=status]");
  const endpoint = panel.dataset.endpoint;
  let csrfToken;

  function renderList(id, records, label, action) {
    const list = panel.querySelector("#" + id);
    list.replaceChildren(...records.map(record => {
      const row = document.createElement("li");
      const control = document.createElement("button");
      control.className = "btn small";
      control.type = "button";
      control.textContent = label;
      control.addEventListener("click", () => action(record, control));
      row.append(record.name + " · " + record.flat + " ", control);
      return row;
    }));
    if (!records.length) {
      const row = document.createElement("li");
      row.textContent = "None.";
      list.append(row);
    }
  }

  async function save(url, body, control, success) {
    control.disabled = true;
    try {
      await operationsRequest(url, {method: "POST", headers: {"X-CSRF-Token": csrfToken}, body});
      if (control === button) form.reset();
      status.textContent = success;
      await load();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      control.disabled = false;
    }
  }

  async function load() {
    const data = await operationsRequest(endpoint);
    csrfToken = data.csrf_token;
    form.elements.flat_id.replaceChildren(new Option("Choose a flat", ""));
    for (const flat of data.flats) form.elements.flat_id.add(new Option(flat.number, flat.id));
    button.disabled = !data.flats.length;
    renderList("gate-expected", data.expected, "Check in", (record, control) =>
      save(endpoint, new URLSearchParams({visitor_id: record.id}), control, "Visitor checked in."));
    renderList("gate-inside", data.inside, "Check out", (record, control) =>
      save("/gate/check-out/" + record.id, null, control, "Visitor checked out."));
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!button.disabled) save(endpoint, new FormData(form), button, "Visitor checked in.");
  });
  try {
    await load();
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
