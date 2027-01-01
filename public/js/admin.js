
"use strict";

/* =====================================
   SERAVYN ADMIN PANEL
   Main Admin JavaScript
===================================== */

const API_BASE = "/api";

const adminState = {
  token: localStorage.getItem("seravyn_admin_token") || "",
  admin: JSON.parse(localStorage.getItem("seravyn_admin") || "null"),
  users: [],
  orders: [],
  payments: [],
  services: [],
  settings: {},
  customizations: {},
  currentPage: "dashboard"
};

/* =====================================
   API HELPER
===================================== */

async function adminRequest(endpoint, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {})
  };

  if (adminState.token) {
    headers.Authorization = `Bearer ${adminState.token}`;
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers
  });

  let data = {};

  try {
    data = await response.json();
  } catch {
    throw new Error("সার্ভার থেকে সঠিক উত্তর পাওয়া যায়নি");
  }

  if (!response.ok) {
    if (response.status === 401) {
      adminLogout();
    }

    throw new Error(data.message || "অনুরোধ সম্পন্ন হয়নি");
  }

  return data;
}

/* =====================================
   MESSAGE
===================================== */

function adminMessage(message, type = "success") {
  let box = document.querySelector("#admin-message");

  if (!box) {
    box = document.createElement("div");
    box.id = "admin-message";
    document.body.prepend(box);
  }

  box.textContent = message;
  box.dataset.type = type;
  box.style.display = "block";

  clearTimeout(box.messageTimer);

  box.messageTimer = setTimeout(() => {
    box.style.display = "none";
  }, 4000);
}

/* =====================================
   ADMIN LOGIN
===================================== */

async function adminLogin(form) {
  const formData = new FormData(form);

  try {
    const data = await adminRequest("/auth/admin/login", {
      method: "POST",
      body: JSON.stringify({
        username: formData.get("username"),
        password: formData.get("password")
      })
    });

    adminState.token = data.token;
    adminState.admin = data.admin;

    localStorage.setItem("seravyn_admin_token", data.token);
    localStorage.setItem(
      "seravyn_admin",
      JSON.stringify(data.admin)
    );

    showAdminPage("dashboard");

    await loadAdminDashboard();

    adminMessage("সফলভাবে লগইন হয়েছে");
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

function adminLogout() {
  adminState.token = "";
  adminState.admin = null;

  localStorage.removeItem("seravyn_admin_token");
  localStorage.removeItem("seravyn_admin");

  showAdminPage("login");
}

/* =====================================
   PAGE NAVIGATION
===================================== */

function showAdminPage(page) {
  adminState.currentPage = page;

  document.querySelectorAll("[data-admin-page]").forEach(element => {
    element.hidden = element.dataset.adminPage !== page;
  });

  document.querySelectorAll("[data-admin-link]").forEach(element => {
    element.classList.toggle(
      "active",
      element.dataset.adminLink === page
    );
  });
}

/* =====================================
   DASHBOARD
===================================== */

async function loadAdminDashboard() {
  try {
    const data = await adminRequest("/admin/stats");

    const stats = data.stats || data;

    setAdminText("[data-stat-users]", stats.total_users);
    setAdminText("[data-stat-orders]", stats.total_orders);
    setAdminText("[data-stat-revenue]", money(stats.total_revenue));
    setAdminText("[data-stat-profit]", money(stats.total_profit));

  } catch (error) {
    adminMessage(error.message, "error");
  }
}

/* =====================================
   CUSTOMERS
===================================== */

async function loadCustomers() {
  try {
    const data = await adminRequest("/admin/users");

    adminState.users = data.users || [];

    renderAdminTable(
      "#customers-table tbody",
      adminState.users,
      [
        "id",
        "name",
        "username",
        "email",
        "mobile",
        "balance"
      ]
    );
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function updateCustomer(userId, form) {
  const formData = new FormData(form);

  try {
    const data = await adminRequest(`/admin/users/${userId}`, {
      method: "PUT",
      body: JSON.stringify({
        name: formData.get("name"),
        username: formData.get("username"),
        email: formData.get("email"),
        mobile: formData.get("mobile")
      })
    });

    adminMessage(data.message || "কাস্টমার তথ্য আপডেট হয়েছে");

    await loadCustomers();
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function resetCustomerPassword(userId, newPassword) {
  try {
    const data = await adminRequest(
      `/admin/users/${userId}/reset-password`,
      {
        method: "POST",
        body: JSON.stringify({
          password: newPassword
        })
      }
    );

    adminMessage(data.message || "পাসওয়ার্ড পরিবর্তন হয়েছে");
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function changeCustomerStatus(userId, blocked) {
  try {
    const data = await adminRequest("/admin/block-user", {
      method: "POST",
      body: JSON.stringify({
        user_id: Number(userId),
        blocked: Boolean(blocked)
      })
    });

    adminMessage(data.message || "অ্যাকাউন্টের অবস্থা পরিবর্তন হয়েছে");

    await loadCustomers();
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

/* =====================================
   WALLET MANAGEMENT
===================================== */

async function adjustCustomerBalance(userId, amount, action) {
  const endpoint = action === "add"
    ? "/admin/add-balance"
    : "/admin/deduct-balance";

  try {
    const data = await adminRequest(endpoint, {
      method: "POST",
      body: JSON.stringify({
        user_id: Number(userId),
        amount: Number(amount)
      })
    });

    adminMessage(data.message || "ওয়ালেট ব্যালেন্স আপডেট হয়েছে");

    await loadCustomers();
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

/* =====================================
   ORDERS
===================================== */

async function loadAdminOrders() {
  try {
    const data = await adminRequest("/orders/all");

    adminState.orders = data.orders || [];

    renderAdminTable(
      "#admin-orders-table tbody",
      adminState.orders,
      [
        "id",
        "order_id",
        "username",
        "service_name",
        "link",
        "quantity",
        "charge",
        "status",
        "main_provider_order_id"
      ]
    );
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function updateOrder(orderId, status, providerOrderId = "") {
  try {
    const data = await adminRequest("/orders/update-status", {
      method: "POST",
      body: JSON.stringify({
        order_id: Number(orderId),
        status,
        main_provider_order_id: providerOrderId
      })
    });

    adminMessage(data.message || "অর্ডার আপডেট হয়েছে");

    await loadAdminOrders();
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

/* =====================================
   PAYMENTS
===================================== */

async function loadAdminPayments() {
  try {
    const data = await adminRequest("/payments/all");

    adminState.payments = data.payments || [];

    renderAdminTable(
      "#payments-table tbody",
      adminState.payments,
      [
        "id",
        "username",
        "amount",
        "utr",
        "status",
        "created_at"
      ]
    );
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function approvePayment(paymentId) {
  try {
    const data = await adminRequest("/payments/approve", {
      method: "POST",
      body: JSON.stringify({
        payment_id: Number(paymentId)
      })
    });

    adminMessage(data.message || "পেমেন্ট অনুমোদিত হয়েছে");

    await loadAdminPayments();
    await loadCustomers();
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function rejectPayment(paymentId) {
  try {
    const data = await adminRequest("/payments/reject", {
      method: "POST",
      body: JSON.stringify({
        payment_id: Number(paymentId)
      })
    });

    adminMessage(data.message || "পেমেন্ট বাতিল হয়েছে");

    await loadAdminPayments();
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

/* =====================================
   SERVICES
===================================== */

async function loadAdminServices() {
  try {
    const data = await adminRequest("/services/all");

    adminState.services = data.services || [];

    renderAdminTable(
      "#admin-services-table tbody",
      adminState.services,
      [
        "id",
        "name",
        "category",
        "provider_price",
        "selling_price",
        "profit",
        "min_qty",
        "max_qty",
        "description"
      ]
    );
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function addService(form) {
  const formData = new FormData(form);

  try {
    const data = await adminRequest("/services/add", {
      method: "POST",
      body: JSON.stringify({
        name: formData.get("name"),
        category: formData.get("category"),
        provider_price: Number(formData.get("provider_price")),
        selling_price: Number(formData.get("selling_price")),
        min_qty: Number(formData.get("min_qty")),
        max_qty: Number(formData.get("max_qty")),
        description: formData.get("description")
      })
    });

    adminMessage(data.message || "সার্ভিস যোগ হয়েছে");

    form.reset();
    await loadAdminServices();
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function editService(serviceId, form) {
  const formData = new FormData(form);

  try {
    const data = await adminRequest("/services/update", {
      method: "POST",
      body: JSON.stringify({
        id: Number(serviceId),
        name: formData.get("name"),
        category: formData.get("category"),
        provider_price: Number(formData.get("provider_price")),
        selling_price: Number(formData.get("selling_price")),
        min_qty: Number(formData.get("min_qty")),
        max_qty: Number(formData.get("max_qty")),
        description: formData.get("description")
      })
    });

    adminMessage(data.message || "সার্ভিস আপডেট হয়েছে");

    await loadAdminServices();
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function deleteService(serviceId) {
  if (!confirm("আপনি কি এই সার্ভিসটি মুছে ফেলতে চান?")) return;

  try {
    const data = await adminRequest("/services/delete", {
      method: "POST",
      body: JSON.stringify({
        id: Number(serviceId)
      })
    });

    adminMessage(data.message || "সার্ভিস মুছে ফেলা হয়েছে");

    await loadAdminServices();
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

/* =====================================
   WEBSITE SETTINGS
===================================== */

async function loadWebsiteSettings() {
  try {
    const data = await adminRequest("/admin/settings");

    adminState.settings = data.settings || {};

    const form = document.querySelector("#website-settings-form");

    if (form) {
      Object.entries(adminState.settings).forEach(([key, value]) => {
        if (form.elements[key]) {
          form.elements[key].value = value ?? "";
        }
      });
    }
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function saveWebsiteSettings(form) {
  const formData = new FormData(form);
  const settings = Object.fromEntries(formData.entries());

  settings.min_add_funds = Number(settings.min_add_funds);
  settings.max_add_funds = Number(settings.max_add_funds);

  try {
    const data = await adminRequest("/admin/settings", {
      method: "POST",
      body: JSON.stringify(settings)
    });

    adminMessage(data.message || "ওয়েবসাইট সেটিংস সংরক্ষিত হয়েছে");

    await loadWebsiteSettings();
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

/* =====================================
   PANEL CUSTOMIZATION
===================================== */

async function loadCustomizations() {
  try {
    const data = await adminRequest("/settings/admin");

    adminState.customizations = data.customizations || {};

    document.querySelectorAll("[data-customization-key]").forEach(input => {
      const key = input.dataset.customizationKey;

      if (adminState.customizations[key] !== undefined) {
        input.value = typeof adminState.customizations[key] === "object"
          ? JSON.stringify(adminState.customizations[key])
          : adminState.customizations[key];
      }
    });
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function saveCustomization(key, value) {
  let parsedValue = value;

  if (typeof value === "string") {
    try {
      parsedValue = JSON.parse(value);
    } catch {
      parsedValue = value;
    }
  }

  try {
    const data = await adminRequest(
      `/settings/admin/customization/${encodeURIComponent(key)}`,
      {
        method: "PUT",
        body: JSON.stringify({
          content: parsedValue
        })
      }
    );

    adminMessage(data.message || "ডিজাইন সেটিংস সংরক্ষিত হয়েছে");

    await loadCustomizations();
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

/* =====================================
   PAGE CUSTOMIZATION
===================================== */

async function loadPageCustomizations() {
  try {
    const data = await adminRequest("/settings/admin/pages");

    const pages = data.pages || [];

    renderAdminTable(
      "#page-customizations-table tbody",
      pages,
      ["page_slug", "content_json", "updated_at"]
    );
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function savePageCustomization(slug, content) {
  let parsedContent = content;

  if (typeof content === "string") {
    try {
      parsedContent = JSON.parse(content);
    } catch {
      adminMessage("সঠিক JSON কনটেন্ট দিন", "error");
      return;
    }
  }

  try {
    const data = await adminRequest(
      `/settings/admin/pages/${encodeURIComponent(slug)}`,
      {
        method: "PUT",
        body: JSON.stringify({
          content: parsedContent
        })
      }
    );

    adminMessage(data.message || "পেজের ডিজাইন সংরক্ষিত হয়েছে");

    await loadPageCustomizations();
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

/* =====================================
   LANGUAGE MANAGEMENT
===================================== */

async function loadAllTranslations() {
  try {
    const data = await adminRequest("/languages/admin/all");

    const translations = data.translations || [];

    renderAdminTable(
      "#translations-table tbody",
      translations,
      ["language", "translation_key", "translation_value"]
    );
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function updateTranslation(language, key, value) {
  try {
    const data = await adminRequest("/languages/admin/update", {
      method: "PUT",
      body: JSON.stringify({
        language,
        translation_key: key,
        translation_value: value
      })
    });

    adminMessage(data.message || "অনুবাদ সংরক্ষিত হয়েছে");

    await loadAllTranslations();
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

/* =====================================
   CUSTOMER EXPORT
===================================== */

async function exportCustomers(format = "csv") {
  try {
    if (!["csv", "excel"].includes(format)) {
      throw new Error("অবৈধ Export Format");
    }

    if (!adminState.users.length) {
      await loadCustomers();
    }

    const columns = [
      "id",
      "name",
      "username",
      "email",
      "mobile",
      "balance"
    ];

    const rows = [
      columns,
      ...adminState.users.map(user =>
        columns.map(column => user[column] ?? "")
      )
    ];

    const csv = "\uFEFF" + rows.map(row =>
      row.map(value =>
        `"${String(value).replace(/"/g, '""')}"`
      ).join(",")
    ).join("\r\n");

    const blob = new Blob(
      [csv],
      { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `seravyn-customers-${Date.now()}.csv`;
    link.click();

    URL.revokeObjectURL(url);

    adminMessage(
      format === "excel"
        ? "CSV ফাইল তৈরি হয়েছে; এটি Excel-এ খোলা যাবে"
        : "CSV Export সম্পন্ন হয়েছে"
    );
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

/* =====================================
   COMMON HELPERS
===================================== */

function money(amount) {
  return "₹" + Number(amount || 0).toFixed(2);
}

function setAdminText(selector, value) {
  const element = document.querySelector(selector);

  if (element && value !== undefined && value !== null) {
    element.textContent = value;
  }
}

function renderAdminTable(selector, rows, columns) {
  const tbody = document.querySelector(selector);
  if (!tbody) return;

  tbody.replaceChildren();

  rows.forEach(row => {
    const tr = document.createElement("tr");

    columns.forEach(column => {
      const td = document.createElement("td");
      const value = row[column];

      td.textContent =
        value === undefined || value === null
          ? ""
          : String(value);

      tr.appendChild(td);
    });

    tbody.appendChild(tr);
  });
}

/* =====================================
   EVENT LISTENERS
===================================== */

document.addEventListener("submit", event => {
  const form = event.target;

  if (form.matches("#admin-login-form")) {
    event.preventDefault();
    adminLogin(form);
  }

  if (form.matches("#add-service-form")) {
    event.preventDefault();
    addService(form);
  }

  if (form.matches("#website-settings-form")) {
    event.preventDefault();
    saveWebsiteSettings(form);
  }

  if (form.matches("[data-edit-customer-form]")) {
    event.preventDefault();

    updateCustomer(
      form.dataset.userId,
      form
    );
  }

  if (form.matches("[data-edit-service-form]")) {
    event.preventDefault();

    editService(
      form.dataset.serviceId,
      form
    );
  }
});

document.addEventListener("click", event => {
  const pageLink = event.target.closest("[data-admin-link]");

  if (pageLink) {
    showAdminPage(pageLink.dataset.adminLink);
  }

  const button = event.target.closest("[data-admin-action]");

  if (!button) return;

  const action = button.dataset.adminAction;
  const id = button.dataset.id;

  if (action === "logout") adminLogout();
  if (action === "load-customers") loadCustomers();
  if (action === "load-orders") loadAdminOrders();
  if (action === "load-payments") loadAdminPayments();
  if (action === "load-services") loadAdminServices();
  if (action === "load-settings") loadWebsiteSettings();
  if (action === "load-customizations") loadCustomizations();
  if (action === "load-pages") loadPageCustomizations();
  if (action === "load-translations") loadAllTranslations();

  if (action === "approve-payment") approvePayment(id);
  if (action === "reject-payment") rejectPayment(id);
  if (action === "delete-service") deleteService(id);

  if (action === "export-csv") exportCustomers("csv");
  if (action === "export-excel") exportCustomers("excel");
});

document.addEventListener("change", event => {
  const input = event.target;

  if (input.matches("[data-customization-key]")) {
    saveCustomization(
      input.dataset.customizationKey,
      input.value
    );
  }

  if (input.matches("[data-translation]")) {
    updateTranslation(
      input.dataset.language,
      input.dataset.translation,
      input.value
    );
  }
});

/* =====================================
   INITIALIZATION
===================================== */

document.addEventListener("DOMContentLoaded", async () => {
  if (!adminState.token) {
    showAdminPage("login");
    return;
  }

  showAdminPage("dashboard");

  await Promise.all([
    loadAdminDashboard(),
    loadCustomers(),
    loadAdminOrders(),
    loadAdminPayments(),
    loadAdminServices(),
    loadWebsiteSettings(),
    loadCustomizations()
  ]);
});
