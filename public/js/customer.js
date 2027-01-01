
"use strict";

/* =====================================
   SERAVYN CUSTOMER PANEL
   Main Customer JavaScript
===================================== */

const API_BASE = "/api";

const state = {
  token: localStorage.getItem("seravyn_token") || "",
  user: JSON.parse(localStorage.getItem("seravyn_user") || "null"),
  language: localStorage.getItem("seravyn_language") || "bn",
  theme: localStorage.getItem("seravyn_theme") || "light",
  services: [],
  orders: [],
  payments: []
};

/* =====================================
   API HELPER
===================================== */

async function apiRequest(endpoint, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {})
  };

  if (state.token) {
    headers.Authorization = `Bearer ${state.token}`;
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
    throw new Error(data.message || "অনুরোধটি সম্পন্ন হয়নি");
  }

  return data;
}

/* =====================================
   MESSAGE
===================================== */

function showMessage(message, type = "success") {
  let box = document.querySelector("#customer-message");

  if (!box) {
    box = document.createElement("div");
    box.id = "customer-message";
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
   AUTHENTICATION
===================================== */

function saveLogin(data) {
  state.token = data.token;
  state.user = data.user;

  localStorage.setItem("seravyn_token", data.token);
  localStorage.setItem("seravyn_user", JSON.stringify(data.user));

  updateUserInterface();
  showPage("dashboard");
  loadDashboard();
}

async function loginCustomer(form) {
  const formData = new FormData(form);

  try {
    const data = await apiRequest("/auth/login", {
      method: "POST",
      body: JSON.stringify({
        username: formData.get("username"),
        password: formData.get("password")
      })
    });

    saveLogin(data);
    showMessage("সফলভাবে লগইন হয়েছে");
  } catch (error) {
    showMessage(error.message, "error");
  }
}

async function registerCustomer(form) {
  const formData = new FormData(form);

  try {
    const data = await apiRequest("/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: formData.get("name"),
        username: formData.get("username"),
        email: formData.get("email"),
        mobile: formData.get("mobile"),
        password: formData.get("password")
      })
    });

    if (data.token) {
      saveLogin(data);
    }

    showMessage(data.message || "রেজিস্ট্রেশন সম্পন্ন হয়েছে");
  } catch (error) {
    showMessage(error.message, "error");
  }
}

function logoutCustomer() {
  state.token = "";
  state.user = null;

  localStorage.removeItem("seravyn_token");
  localStorage.removeItem("seravyn_user");

  updateUserInterface();
  showPage("login");
}

/* =====================================
   USER INTERFACE
===================================== */

function updateUserInterface() {
  document.querySelectorAll("[data-user-name]").forEach(element => {
    element.textContent = state.user?.name ||
      state.user?.username || "";
  });

  document.querySelectorAll("[data-user-balance]").forEach(element => {
    element.textContent = formatMoney(state.user?.balance || 0);
  });

  document.querySelectorAll("[data-auth-required]").forEach(element => {
    element.style.display = state.token ? "" : "none";
  });

  document.querySelectorAll("[data-guest-only]").forEach(element => {
    element.style.display = state.token ? "none" : "";
  });
}

function showPage(pageName) {
  document.querySelectorAll("[data-page]").forEach(page => {
    page.hidden = page.dataset.page !== pageName;
  });

  document.querySelectorAll("[data-page-link]").forEach(link => {
    link.classList.toggle(
      "active",
      link.dataset.pageLink === pageName
    );
  });
}

/* =====================================
   DASHBOARD
===================================== */

async function loadDashboard() {
  if (!state.token) return;

  try {
    const [ordersData, profileData] = await Promise.all([
      apiRequest("/orders"),
      apiRequest("/profile")
    ]);

    state.orders = ordersData.orders || [];

    if (profileData.user) {
      state.user = profileData.user;
      localStorage.setItem(
        "seravyn_user",
        JSON.stringify(state.user)
      );
    }

    updateUserInterface();

    setText("[data-total-orders]", state.orders.length);

    setText(
      "[data-total-spent]",
      formatMoney(
        state.orders.reduce(
          (total, order) => total + Number(order.charge || 0),
          0
        )
      )
    );

    renderRecentOrders();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

/* =====================================
   SERVICES
===================================== */

async function loadServices() {
  try {
    const data = await apiRequest("/services");

    state.services = data.services || [];

    renderServices();
    populateServiceSelect();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

function renderServices() {
  const container = document.querySelector("#services-list");
  if (!container) return;

  container.replaceChildren();

  state.services.forEach(service => {
    const item = document.createElement("div");
    item.className = "service-card";

    const title = document.createElement("h3");
    title.textContent = service.name;

    const category = document.createElement("p");
    category.textContent = service.category || "";

    const description = document.createElement("p");
    description.textContent = service.description || "";

    const price = document.createElement("p");
    price.textContent =
      `প্রতি ১০০০: ${formatMoney(service.selling_price)}`;

    const limits = document.createElement("p");
    limits.textContent =
      `সর্বনিম্ন: ${service.min_qty} | সর্বোচ্চ: ${service.max_qty}`;

    item.append(title, category, description, price, limits);
    container.appendChild(item);
  });
}

function populateServiceSelect() {
  const select = document.querySelector("#order-service");
  if (!select) return;

  select.replaceChildren();

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "সার্ভিস নির্বাচন করুন";
  select.appendChild(placeholder);

  state.services.forEach(service => {
    const option = document.createElement("option");

    option.value = service.id;
    option.textContent = service.name;
    option.dataset.price = service.selling_price;
    option.dataset.min = service.min_qty;
    option.dataset.max = service.max_qty;

    select.appendChild(option);
  });
}

/* =====================================
   NEW ORDER
===================================== */

function calculateOrderCharge() {
  const service = document.querySelector("#order-service");
  const quantity = document.querySelector("#order-quantity");
  const charge = document.querySelector("#order-charge");

  if (!service || !quantity || !charge) return;

  const selected = service.selectedOptions[0];

  const price = Number(selected?.dataset.price || 0);
  const qty = Number(quantity.value || 0);

  charge.value = qty > 0
    ? (price * qty / 1000).toFixed(2)
    : "0.00";
}

async function submitOrder(form) {
  const formData = new FormData(form);

  try {
    const data = await apiRequest("/orders", {
      method: "POST",
      body: JSON.stringify({
        service_id: Number(formData.get("service_id")),
        link: formData.get("link"),
        quantity: Number(formData.get("quantity"))
      })
    });

    showMessage(data.message || "অর্ডার সফলভাবে জমা হয়েছে");

    form.reset();
    calculateOrderCharge();

    await loadDashboard();
    await loadOrders();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

/* =====================================
   ORDERS
===================================== */

async function loadOrders() {
  try {
    const data = await apiRequest("/orders");

    state.orders = data.orders || [];

    renderOrders();
    renderRecentOrders();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

function renderOrders() {
  renderTable(
    "#orders-table tbody",
    state.orders,
    [
      "order_id",
      "service_name",
      "link",
      "quantity",
      "charge",
      "status"
    ]
  );
}

function renderRecentOrders() {
  renderTable(
    "#recent-orders tbody",
    state.orders.slice(0, 5),
    [
      "order_id",
      "service_name",
      "charge",
      "status"
    ]
  );
}

/* =====================================
   ADD FUNDS
===================================== */

async function loadPaymentSettings() {
  try {
    const data = await apiRequest("/settings/public");
    const settings = data.settings || {};

    setText("[data-payment-upi]", settings.upi_id || "");
    setText("[data-min-add-funds]", settings.min_add_funds);
    setText("[data-max-add-funds]", settings.max_add_funds);
  } catch (error) {
    showMessage(error.message, "error");
  }
}

async function submitPayment(form) {
  const formData = new FormData(form);

  try {
    const data = await apiRequest("/payments/add", {
      method: "POST",
      body: JSON.stringify({
        amount: Number(formData.get("amount")),
        utr: formData.get("utr")
      })
    });

    showMessage(data.message || "পেমেন্ট অনুরোধ জমা হয়েছে");

    form.reset();
    await loadPaymentHistory();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

/* =====================================
   PAYMENT HISTORY
===================================== */

async function loadPaymentHistory() {
  if (!state.user?.id) return;

  try {
    const data = await apiRequest(
      `/payments/user/${state.user.id}`
    );

    state.payments = data.payments || [];

    renderTable(
      "#payment-history tbody",
      state.payments,
      ["amount", "utr", "status", "created_at"]
    );
  } catch (error) {
    showMessage(error.message, "error");
  }
}

/* =====================================
   PROFILE
===================================== */

async function loadProfile() {
  try {
    const data = await apiRequest("/profile");
    const user = data.user;

    if (!user) return;

    state.user = user;

    localStorage.setItem(
      "seravyn_user",
      JSON.stringify(user)
    );

    updateUserInterface();

    const form = document.querySelector("#profile-form");
    if (!form) return;

    ["name", "username", "email", "mobile"].forEach(field => {
      if (form.elements[field]) {
        form.elements[field].value = user[field] || "";
      }
    });
  } catch (error) {
    showMessage(error.message, "error");
  }
}

async function updateProfile(form) {
  const formData = new FormData(form);

  try {
    const data = await apiRequest("/profile", {
      method: "PUT",
      body: JSON.stringify({
        name: formData.get("name"),
        username: formData.get("username"),
        email: formData.get("email"),
        mobile: formData.get("mobile")
      })
    });

    if (data.user) {
      state.user = data.user;

      localStorage.setItem(
        "seravyn_user",
        JSON.stringify(data.user)
      );
    }

    updateUserInterface();
    showMessage(data.message || "প্রোফাইল আপডেট হয়েছে");
  } catch (error) {
    showMessage(error.message, "error");
  }
}

/* =====================================
   CHANGE PASSWORD
===================================== */

async function changePassword(form) {
  const formData = new FormData(form);

  try {
    const data = await apiRequest("/profile/change-password", {
      method: "PUT",
      body: JSON.stringify({
        current_password: formData.get("current_password"),
        new_password: formData.get("new_password")
      })
    });

    showMessage(data.message || "পাসওয়ার্ড পরিবর্তন হয়েছে");
    form.reset();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

/* =====================================
   LANGUAGE
===================================== */

async function changeLanguage(language) {
  if (!["bn", "en", "hi"].includes(language)) return;

  state.language = language;
  localStorage.setItem("seravyn_language", language);

  try {
    const data = await apiRequest(`/languages/${language}`);
    const translations = data.translations || {};

    document.querySelectorAll("[data-i18n]").forEach(element => {
      const key = element.dataset.i18n;

      if (translations[key] !== undefined) {
        element.textContent = translations[key];
      }
    });

    document.documentElement.lang = language;
  } catch (error) {
    showMessage(error.message, "error");
  }
}

/* =====================================
   LIGHT / DARK MODE
===================================== */

function changeTheme(theme) {
  if (!["light", "dark"].includes(theme)) return;

  state.theme = theme;

  localStorage.setItem("seravyn_theme", theme);

  document.documentElement.dataset.theme = theme;
  document.body.classList.toggle("dark-mode", theme === "dark");
}

/* =====================================
   COMMON HELPERS
===================================== */

function formatMoney(amount) {
  return "₹" + Number(amount || 0).toFixed(2);
}

function setText(selector, value) {
  const element = document.querySelector(selector);

  if (element && value !== undefined && value !== null) {
    element.textContent = value;
  }
}

function renderTable(selector, rows, columns) {
  const tbody = document.querySelector(selector);
  if (!tbody) return;

  tbody.replaceChildren();

  rows.forEach(row => {
    const tr = document.createElement("tr");

    columns.forEach(column => {
      const td = document.createElement("td");
      const value = row[column];

      td.textContent = value === undefined || value === null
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

  if (form.matches("#login-form")) {
    event.preventDefault();
    loginCustomer(form);
  }

  if (form.matches("#register-form")) {
    event.preventDefault();
    registerCustomer(form);
  }

  if (form.matches("#order-form")) {
    event.preventDefault();
    submitOrder(form);
  }

  if (form.matches("#add-funds-form")) {
    event.preventDefault();
    submitPayment(form);
  }

  if (form.matches("#profile-form")) {
    event.preventDefault();
    updateProfile(form);
  }

  if (form.matches("#change-password-form")) {
    event.preventDefault();
    changePassword(form);
  }
});

document.addEventListener("click", event => {
  const pageLink = event.target.closest("[data-page-link]");

  if (pageLink) {
    showPage(pageLink.dataset.pageLink);
  }

  if (event.target.closest("[data-logout]")) {
    logoutCustomer();
  }
});

document.addEventListener("change", event => {
  if (event.target.matches("#order-service, #order-quantity")) {
    calculateOrderCharge();
  }

  if (event.target.matches("[data-language]")) {
    changeLanguage(event.target.value);
  }

  if (event.target.matches("[data-theme]")) {
    changeTheme(event.target.dataset.theme);
  }
});

/* =====================================
   INITIALIZATION
===================================== */

document.addEventListener("DOMContentLoaded", async () => {
  changeTheme(state.theme);
  updateUserInterface();

  if (state.token) {
    showPage("dashboard");

    await Promise.all([
      loadDashboard(),
      loadServices(),
      loadPaymentSettings(),
      loadPaymentHistory(),
      loadProfile()
    ]);
  } else {
    showPage("login");
    await loadServices();
  }

  changeLanguage(state.language);
});
