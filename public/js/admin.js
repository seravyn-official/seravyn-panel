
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
    if (!response.ok) {
      throw new Error("সার্ভার থেকে সঠিক উত্তর পাওয়া যায়নি");
    }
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
    box.className = "admin-alert";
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

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function makeActionButton(label, action, id, extra = {}) {
  const button = document.createElement("button");

  button.type = "button";
  button.className = "admin-btn admin-btn-secondary";
  button.textContent = label;
  button.dataset.adminAction = action;
  button.dataset.id = String(id);

  Object.entries(extra).forEach(([key, value]) => {
    button.dataset[key] = String(value);
  });

  return button;
}

function addCell(row, value) {
  const cell = document.createElement("td");
  cell.textContent = value === undefined || value === null
    ? ""
    : String(value);

  row.appendChild(cell);
  return cell;
}

function addActionCell(row, buttons) {
  const cell = document.createElement("td");
  const wrapper = document.createElement("div");

  wrapper.className = "admin-toolbar";

  buttons.forEach(button => wrapper.appendChild(button));

  cell.appendChild(wrapper);
  row.appendChild(cell);
}

/* =====================================
   ADMIN LOGIN / LOGOUT
===================================== */

async function adminLogin(form) {
  const formData = new FormData(form);

  try {
    const data = await adminRequest("/auth/admin/login", {
      method: "POST",
      body: JSON.stringify({
        username: formData.get("identity") || formData.get("username"),
        email: formData.get("identity") || "",
        password: formData.get("password")
      })
    });

    if (!data.token) {
      throw new Error("লগইন টোকেন পাওয়া যায়নি");
    }

    adminState.token = data.token;
    adminState.admin = data.admin || null;

    localStorage.setItem("seravyn_admin_token", data.token);
    localStorage.setItem(
      "seravyn_admin",
      JSON.stringify(data.admin || null)
    );

    showAdminPage("dashboard");

    await loadInitialAdminData();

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
  adminMessage("আপনি লগআউট করেছেন");
}


/* =====================================
   ADMIN PASSWORD RECOVERY / SECURITY
===================================== */

function setPasswordFormMessage(selector, message, type = "success") {
  const box = document.querySelector(selector);
  if (!box) {
    adminMessage(message, type);
    return;
  }

  box.textContent = message;
  box.dataset.type = type;
  box.style.display = "block";
}

function clearAdminSession(message) {
  adminState.token = "";
  adminState.admin = null;

  localStorage.removeItem("seravyn_admin_token");
  localStorage.removeItem("seravyn_admin");

  const loginForm = document.querySelector("#admin-login-form");
  const forgotForm = document.querySelector("#admin-forgot-password-form");
  const forgotToggle = document.querySelector("#admin-forgot-password-open");

  if (loginForm) loginForm.reset();
  if (forgotForm) {
    forgotForm.reset();
    forgotForm.classList.add("admin-hidden");
  }
  if (forgotToggle) {
    const wrapper = forgotToggle.closest("p");
    if (wrapper) wrapper.hidden = false;
  }

  showAdminPage("login");
  adminMessage(message);
}

function ensureForgotEmailField() {
  const form = document.querySelector("#admin-forgot-password-form");
  if (!form) return null;

  let emailInput = form.querySelector("#admin-forgot-email");
  if (emailInput) return emailInput;

  const messageBox = form.querySelector("#admin-forgot-password-message");
  const label = document.createElement("label");
  label.htmlFor = "admin-forgot-email";
  label.textContent = "Registered Email";

  emailInput = document.createElement("input");
  emailInput.type = "email";
  emailInput.id = "admin-forgot-email";
  emailInput.name = "email";
  emailInput.placeholder = "Enter your registered email";
  emailInput.autocomplete = "email";
  emailInput.required = true;

  if (messageBox) {
    messageBox.insertAdjacentElement("afterend", label);
    label.insertAdjacentElement("afterend", emailInput);
  } else {
    form.insertBefore(emailInput, form.firstChild);
    form.insertBefore(label, emailInput);
  }

  return emailInput;
}

function showForgotPasswordForm(show) {
  const loginForm = document.querySelector("#admin-login-form");
  const forgotForm = document.querySelector("#admin-forgot-password-form");
  const forgotToggle = document.querySelector("#admin-forgot-password-open");

  if (!loginForm || !forgotForm) return;

  loginForm.classList.toggle("admin-hidden", show);
  forgotForm.classList.toggle("admin-hidden", !show);

  if (forgotToggle) {
    const wrapper = forgotToggle.closest("p");
    if (wrapper) wrapper.hidden = show;
  }

  if (show) {
    const emailInput = ensureForgotEmailField();
    const loginIdentity = document.querySelector(
      '#admin-login-form [name="identity"]'
    );

    if (emailInput && loginIdentity &&
        loginIdentity.value.includes("@") &&
        !emailInput.value) {
      emailInput.value = loginIdentity.value.trim();
    }

    setPasswordFormMessage(
      "#admin-forgot-password-message",
      "",
      "success"
    );
  }
}

async function requestAdminForgotPasswordOtp() {
  const emailInput = ensureForgotEmailField();
  const button = document.querySelector("#admin-forgot-request-otp");
  const email = emailInput?.value.trim() || "";

  if (!emailInput || !email || !emailInput.checkValidity()) {
    setPasswordFormMessage(
      "#admin-forgot-password-message",
      "সঠিক Registered Email লিখুন",
      "error"
    );
    emailInput?.focus();
    return;
  }

  if (button) button.disabled = true;

  try {
    const data = await adminRequest(
      "/auth/admin/forgot-password/request-otp",
      {
        method: "POST",
        body: JSON.stringify({ email })
      }
    );

    setPasswordFormMessage(
      "#admin-forgot-password-message",
      data.message || "আপনার ইমেইলে OTP পাঠানো হয়েছে"
    );
  } catch (error) {
    setPasswordFormMessage(
      "#admin-forgot-password-message",
      error.message,
      "error"
    );
  } finally {
    if (button) button.disabled = false;
  }
}

async function resetAdminPassword(form) {
  const formData = new FormData(form);
  const email = form.querySelector("#admin-forgot-email")?.value.trim() || "";
  const otp = String(formData.get("otp") || "").trim();
  const newPassword = String(formData.get("newPassword") || "");

  if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
    setPasswordFormMessage(
      "#admin-forgot-password-message",
      "সঠিক Registered Email লিখুন",
      "error"
    );
    return;
  }

  if (!/^\d{6}$/.test(otp)) {
    setPasswordFormMessage(
      "#admin-forgot-password-message",
      "৬ সংখ্যার OTP লিখুন",
      "error"
    );
    return;
  }

  if (newPassword.length < 8 || newPassword.length > 128) {
    setPasswordFormMessage(
      "#admin-forgot-password-message",
      "নতুন পাসওয়ার্ড ৮ থেকে ১২৮ অক্ষরের মধ্যে হতে হবে",
      "error"
    );
    return;
  }

  try {
    const data = await adminRequest(
      "/auth/admin/forgot-password/verify-otp",
      {
        method: "POST",
        body: JSON.stringify({
          email,
          otp,
          new_password: newPassword
        })
      }
    );

    clearAdminSession(
      data.message || "পাসওয়ার্ড পরিবর্তন হয়েছে। নতুন পাসওয়ার্ড দিয়ে Login করুন।"
    );
  } catch (error) {
    setPasswordFormMessage(
      "#admin-forgot-password-message",
      error.message,
      "error"
    );
  }
}

async function requestAdminChangePasswordOtp() {
  const button = document.querySelector("#admin-change-request-otp");
  if (button) button.disabled = true;

  try {
    const data = await adminRequest(
      "/admin-profile/change-password/request-otp",
      {
        method: "POST",
        body: JSON.stringify({})
      }
    );

    setPasswordFormMessage(
      "#admin-change-password-message",
      data.message || "আপনার Registered Email-এ OTP পাঠানো হয়েছে"
    );
  } catch (error) {
    setPasswordFormMessage(
      "#admin-change-password-message",
      error.message,
      "error"
    );
  } finally {
    if (button) button.disabled = false;
  }
}

async function changeAdminPassword(form) {
  const formData = new FormData(form);
  const otp = String(formData.get("otp") || "").trim();
  const newPassword = String(formData.get("newPassword") || "");

  if (!/^\d{6}$/.test(otp)) {
    setPasswordFormMessage(
      "#admin-change-password-message",
      "৬ সংখ্যার OTP লিখুন",
      "error"
    );
    return;
  }

  if (newPassword.length < 8 || newPassword.length > 128) {
    setPasswordFormMessage(
      "#admin-change-password-message",
      "নতুন পাসওয়ার্ড ৮ থেকে ১২৮ অক্ষরের মধ্যে হতে হবে",
      "error"
    );
    return;
  }

  try {
    const data = await adminRequest(
      "/admin-profile/change-password/verify-otp",
      {
        method: "POST",
        body: JSON.stringify({
          otp,
          newPassword
        })
      }
    );

    clearAdminSession(
      data.message || "পাসওয়ার্ড পরিবর্তন হয়েছে। আবার Login করুন।"
    );
  } catch (error) {
    setPasswordFormMessage(
      "#admin-change-password-message",
      error.message,
      "error"
    );
  }
}

/* =====================================
   PAGE NAVIGATION
===================================== */

function showAdminPage(page) {
  adminState.currentPage = page;

  const application = document.querySelector("#admin-application");

  if (application) {
    application.hidden = page === "login";
  }

  document.querySelectorAll("[data-admin-page]").forEach(element => {
    element.hidden = element.dataset.adminPage !== page;
  });

  document.querySelectorAll("[data-admin-link]").forEach(element => {
    element.classList.toggle(
      "active",
      element.dataset.adminLink === page
    );
  });

  const loaders = {
    dashboard: loadAdminDashboard,
    customers: loadCustomers,
    orders: loadAdminOrders,
    payments: loadAdminPayments,
    services: loadAdminServices,
    settings: loadWebsiteSettings,
    customizations: loadCustomizations,
    pages: loadPageCustomizations,
    languages: loadAllTranslations
  };

  if (adminState.token && loaders[page]) {
    loaders[page]();
  }
}

/* =====================================
   INITIAL DATA
===================================== */

async function loadInitialAdminData() {
  showAdminPage("dashboard");

  await Promise.allSettled([
    loadAdminDashboard(),
    loadCustomers(),
    loadAdminOrders(),
    loadAdminPayments(),
    loadAdminServices(),
    loadWebsiteSettings(),
    loadCustomizations(),
    loadPageCustomizations(),
    loadAllTranslations()
  ]);
}

/* =====================================
   DASHBOARD
===================================== */

async function loadAdminDashboard() {
  try {
    const data = await adminRequest("/admin/stats");
    const stats = data.stats || data;

    setAdminText("[data-stat-users]", stats.total_users ?? 0);
    setAdminText("[data-stat-orders]", stats.total_orders ?? 0);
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

    const tbody = document.querySelector("#customers-table tbody");
    if (!tbody) return;

    tbody.replaceChildren();

    adminState.users.forEach(user => {
      const row = document.createElement("tr");

      addCell(row, user.id);
      addCell(row, user.name);
      addCell(row, user.username);
      addCell(row, user.email);
      addCell(row, user.mobile);
      addCell(row, money(user.balance));

      addActionCell(row, [
        makeActionButton("Edit", "select-customer", user.id),
        makeActionButton("Add ₹", "add-balance", user.id),
        makeActionButton("Deduct ₹", "deduct-balance", user.id),
        makeActionButton("Reset Password", "reset-password", user.id),
        makeActionButton(
          user.is_blocked || user.blocked ? "Unblock" : "Block",
          "toggle-customer",
          user.id,
          {
            blocked: user.is_blocked || user.blocked ? "false" : "true"
          }
        ),
        makeActionButton("Delete", "delete-customer", user.id)
      ]);

      tbody.appendChild(row);
    });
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

async function resetCustomerPassword(userId) {
  const newPassword = prompt("নতুন পাসওয়ার্ড লিখুন:");

  if (!newPassword) return;

  if (newPassword.length < 8) {
    adminMessage("পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে", "error");
    return;
  }

  try {
    const data = await adminRequest(
      `/admin/users/${userId}/reset-password`,
      {
        method: "POST",
        body: JSON.stringify({ password: newPassword })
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

async function deleteCustomer(userId) {
  const confirmed = confirm(
    "এই Customer-এর অ্যাকাউন্ট, Wallet, Orders, Payments, UTR এবং সংশ্লিষ্ট সব রেকর্ড স্থায়ীভাবে মুছে যাবে। আপনি কি নিশ্চিত?"
  );

  if (!confirmed) return;

  try {
    const data = await adminRequest(`/admin/users/${userId}`, {
      method: "DELETE"
    });

    adminMessage(data.message || "Customer মুছে ফেলা হয়েছে");

    await Promise.all([
      loadCustomers(),
      loadAdminDashboard()
    ]);
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

/* =====================================
   WALLET MANAGEMENT
===================================== */

async function adjustCustomerBalance(userId, action) {
  const amount = Number(prompt("পরিমাণ লিখুন (₹):"));

  if (!Number.isFinite(amount) || amount <= 0) {
    adminMessage("সঠিক পরিমাণ লিখুন", "error");
    return;
  }

  const endpoint = action === "add"
    ? "/admin/add-balance"
    : "/admin/deduct-balance";

  try {
    const data = await adminRequest(endpoint, {
      method: "POST",
      body: JSON.stringify({
        user_id: Number(userId),
        amount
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

    const tbody = document.querySelector("#admin-orders-table tbody");
    if (!tbody) return;

    tbody.replaceChildren();

    adminState.orders.forEach(order => {
      const row = document.createElement("tr");

      addCell(row, order.id);
      addCell(row, order.order_id);
      addCell(row, order.username);
      addCell(row, order.service_name);
      addCell(row, order.link);
      addCell(row, order.quantity);
      addCell(row, money(order.charge));
      addCell(row, order.status);
      addCell(row, order.main_provider_order_id);

      addActionCell(row, [
        makeActionButton("Update", "select-order", order.id)
      ]);

      tbody.appendChild(row);
    });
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

    await Promise.all([
      loadAdminOrders(),
      loadAdminDashboard()
    ]);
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

    const tbody = document.querySelector("#payments-table tbody");
    if (!tbody) return;

    tbody.replaceChildren();

    adminState.payments.forEach(payment => {
      const row = document.createElement("tr");

      addCell(row, payment.id);
      addCell(row, payment.username);
      addCell(row, money(payment.amount));
      addCell(row, payment.utr);
      addCell(row, payment.method || "UPI");
      addCell(row, payment.status);
      addCell(row, payment.created_at);

      const buttons = [];

      if (String(payment.status).toLowerCase() === "pending") {
        buttons.push(
          makeActionButton("Approve", "approve-payment", payment.id),
          makeActionButton("Reject", "reject-payment", payment.id)
        );
      }

      addActionCell(row, buttons);
      tbody.appendChild(row);
    });
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function approvePayment(paymentId) {
  if (!confirm("এই পেমেন্ট অনুমোদন করবেন?")) return;

  try {
    const data = await adminRequest("/payments/approve", {
      method: "POST",
      body: JSON.stringify({ payment_id: Number(paymentId) })
    });

    adminMessage(data.message || "পেমেন্ট অনুমোদিত হয়েছে");

    await Promise.all([
      loadAdminPayments(),
      loadCustomers(),
      loadAdminDashboard()
    ]);
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function rejectPayment(paymentId) {
  if (!confirm("এই পেমেন্ট বাতিল করবেন?")) return;

  try {
    const data = await adminRequest("/payments/reject", {
      method: "POST",
      body: JSON.stringify({ payment_id: Number(paymentId) })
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

    const tbody = document.querySelector("#admin-services-table tbody");
    if (!tbody) return;

    tbody.replaceChildren();

    adminState.services.forEach(service => {
      const row = document.createElement("tr");

      addCell(row, service.id);
      addCell(row, service.name);
      addCell(row, service.category);
      addCell(row, money(service.provider_price));
      addCell(row, money(service.selling_price));
      addCell(row, money(service.profit));
      addCell(row, service.min_qty);
      addCell(row, service.max_qty);
      addCell(row, service.description);

      addActionCell(row, [
        makeActionButton("Edit", "select-service", service.id),
        makeActionButton("Delete", "delete-service", service.id)
      ]);

      tbody.appendChild(row);
    });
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
  if (!confirm("আপনি কি এই সার্ভিসটি স্থায়ীভাবে মুছে ফেলতে চান?")) {
    return;
  }

  try {
    const data = await adminRequest("/services/delete", {
      method: "POST",
      body: JSON.stringify({ id: Number(serviceId) })
    });

    adminMessage(data.message || "সার্ভিস মুছে ফেলা হয়েছে");

    await loadAdminServices();
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

function selectService(serviceId) {
  const service = adminState.services.find(
    item => Number(item.id) === Number(serviceId)
  );

  const form = document.querySelector("[data-edit-service-form]");

  if (!service || !form) return;

  Object.entries(service).forEach(([key, value]) => {
    if (form.elements[key]) {
      form.elements[key].value = value ?? "";
    }
  });

  if (form.elements.id) {
    form.elements.id.value = service.id;
  }

  form.scrollIntoView({ behavior: "smooth", block: "center" });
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

  await loadMaintenanceSettings();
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
   MAINTENANCE MODE
===================================== */

async function loadMaintenanceSettings() {
  try {
    const data = await adminRequest("/settings/admin");

    const settings = data.settings || {};

    const checkbox = document.querySelector("#maintenance-mode");
    const message = document.querySelector("#maintenance-message");

    if (checkbox) {
      checkbox.checked = Boolean(Number(settings.maintenance_mode));
    }

    if (message) {
      message.value = settings.maintenance_message || "";
    }
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function saveMaintenanceSettings() {
  const checkbox = document.querySelector("#maintenance-mode");
  const message = document.querySelector("#maintenance-message");

  if (!checkbox || !message) return;

  try {
    const data = await adminRequest("/settings/admin/maintenance", {
      method: "PUT",
      body: JSON.stringify({
        enabled: checkbox.checked,
        message: message.value.trim()
      })
    });

    adminMessage(data.message || "Maintenance Settings সংরক্ষিত হয়েছে");
    await loadMaintenanceSettings();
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
      const value = adminState.customizations[key];

      if (value !== undefined) {
        input.value = typeof value === "object"
          ? JSON.stringify(value, null, 2)
          : value;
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
        body: JSON.stringify({ content: parsedValue })
      }
    );

    adminMessage(data.message || "ডিজাইন সেটিংস সংরক্ষিত হয়েছে");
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

    const tbody = document.querySelector(
      "#page-customizations-table tbody"
    );

    if (!tbody) return;

    tbody.replaceChildren();

    pages.forEach(page => {
      const row = document.createElement("tr");

      addCell(row, page.page_name || page.title || page.page_slug);
      addCell(row, page.page_slug);

      const contentCell = document.createElement("td");
      const textarea = document.createElement("textarea");

      textarea.className = "admin-input";
      textarea.rows = 4;
      textarea.value = typeof page.content_json === "string"
        ? page.content_json
        : JSON.stringify(page.content_json || {}, null, 2);

      contentCell.appendChild(textarea);

      const saveButton = document.createElement("button");
      saveButton.type = "button";
      saveButton.className = "admin-btn";
      saveButton.textContent = "Save";

      saveButton.addEventListener("click", () => {
        savePageCustomization(page.page_slug, textarea.value);
      });

      contentCell.appendChild(saveButton);
      row.appendChild(contentCell);
      tbody.appendChild(row);
    });
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function savePageCustomization(slug, content) {
  let parsedContent;

  try {
    parsedContent = typeof content === "string"
      ? JSON.parse(content)
      : content;
  } catch {
    adminMessage("সঠিক JSON কনটেন্ট দিন", "error");
    return;
  }

  try {
    const data = await adminRequest(
      `/settings/admin/pages/${encodeURIComponent(slug)}`,
      {
        method: "PUT",
        body: JSON.stringify({ content: parsedContent })
      }
    );

    adminMessage(data.message || "পেজের ডিজাইন সংরক্ষিত হয়েছে");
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

    const tbody = document.querySelector("#translations-table tbody");
    if (!tbody) return;

    tbody.replaceChildren();

    translations.forEach(item => {
      const row = document.createElement("tr");

      const language = item.language_code || item.language || "";
      const key = item.translation_key || "";
      const value = item.translation_value ?? item.value ?? "";

      addCell(row, language);
      addCell(row, key);

      const valueCell = document.createElement("td");
      const input = document.createElement("input");

      input.type = "text";
      input.className = "admin-input";
      input.value = value;
      input.dataset.translation = key;
      input.dataset.language = language;

      valueCell.appendChild(input);

      const saveButton = document.createElement("button");
      saveButton.type = "button";
      saveButton.className = "admin-btn";
      saveButton.textContent = "Save";

      saveButton.addEventListener("click", () => {
        updateTranslation(language, key, input.value);
      });

      valueCell.appendChild(saveButton);
      row.appendChild(valueCell);
      tbody.appendChild(row);
    });
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

async function updateTranslation(language, key, value) {
  try {
    const data = await adminRequest("/languages/admin/update", {
      method: "PUT",
      body: JSON.stringify({
        language_code: language,
        language,
        translation_key: key,
        translation_value: value
      })
    });

    adminMessage(data.message || "অনুবাদ সংরক্ষিত হয়েছে");
  } catch (error) {
    adminMessage(error.message, "error");
  }
}


/* =====================================
   CUSTOMER EXPORT
===================================== */

async function exportCustomers(format = "csv") {
  try {
    if (!adminState.users.length) {
      await loadCustomers();
    }

    if (format === "excel") {
      const response = await fetch(
        `${API_BASE}/admin/users/export?format=xlsx`,
        {
          headers: {
            Authorization: `Bearer ${adminState.token}`
          }
        }
      );

      if (!response.ok) {
        throw new Error(
          "Excel Export API এখনো প্রস্তুত নয়। CSV Export ব্যবহার করুন।"
        );
      }

      const blob = await response.blob();
      downloadBlob(
        blob,
        `seravyn-customers-${Date.now()}.xlsx`
      );

      adminMessage("Excel Export সম্পন্ন হয়েছে");
      return;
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

    downloadBlob(
      blob,
      `seravyn-customers-${Date.now()}.csv`
    );

    adminMessage("CSV Export সম্পন্ন হয়েছে");
  } catch (error) {
    adminMessage(error.message, "error");
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;

  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}


/* =====================================
   FORM EVENT LISTENERS
===================================== */

document.addEventListener("submit", event => {
  const form = event.target;

  if (form.matches("#admin-login-form")) {
    event.preventDefault();
    adminLogin(form);
    return;
  }

  if (form.matches("#admin-forgot-password-form")) {
    event.preventDefault();
    resetAdminPassword(form);
    return;
  }

  if (form.matches("#admin-change-password-form")) {
    event.preventDefault();
    changeAdminPassword(form);
    return;
  }

  if (form.matches("#add-service-form")) {
    event.preventDefault();
    addService(form);
    return;
  }

  if (form.matches("#website-settings-form")) {
    event.preventDefault();
    saveWebsiteSettings(form);
    return;
  }

  if (form.matches("[data-edit-customer-form]")) {
    event.preventDefault();

    const userId =
      form.elements.user_id?.value ||
      form.querySelector("[data-user-id]")?.value;

    if (!userId) {
      adminMessage("Customer ID দিন", "error");
      return;
    }

    updateCustomer(userId, form);
    return;
  }

  if (form.matches("[data-edit-service-form]")) {
    event.preventDefault();

    const serviceId = form.elements.id?.value;

    if (!serviceId) {
      adminMessage("Service ID দিন", "error");
      return;
    }

    editService(serviceId, form);
  }
});


/* =====================================
   CLICK EVENT LISTENERS
===================================== */

document.addEventListener("click", event => {
  if (event.target.closest("#admin-forgot-password-open")) {
    showForgotPasswordForm(true);
    return;
  }

  if (event.target.closest("#admin-forgot-password-back")) {
    showForgotPasswordForm(false);
    return;
  }

  if (event.target.closest("#admin-forgot-request-otp")) {
    requestAdminForgotPasswordOtp();
    return;
  }

  if (event.target.closest("#admin-change-request-otp")) {
    requestAdminChangePasswordOtp();
    return;
  }

  const pageLink = event.target.closest("[data-admin-link]");

  if (pageLink) {
    showAdminPage(pageLink.dataset.adminLink);
    return;
  }

  const button = event.target.closest("[data-admin-action]");

  if (button) {
    const action = button.dataset.adminAction;
    const id = button.dataset.id;

    switch (action) {
      case "logout":
        adminLogout();
        break;

      case "load-customers":
        loadCustomers();
        break;

      case "load-orders":
        loadAdminOrders();
        break;

      case "load-payments":
        loadAdminPayments();
        break;

      case "load-services":
        loadAdminServices();
        break;

      case "load-settings":
        loadWebsiteSettings();
        break;

      case "load-customizations":
        loadCustomizations();
        break;

      case "load-pages":
        loadPageCustomizations();
        break;

      case "load-translations":
        loadAllTranslations();
        break;

      case "approve-payment":
        approvePayment(id);
        break;

      case "reject-payment":
        rejectPayment(id);
        break;

      case "delete-service":
        deleteService(id);
        break;

      case "delete-customer":
        deleteCustomer(id);
        break;

      case "add-balance":
        adjustCustomerBalance(id, "add");
        break;

      case "deduct-balance":
        adjustCustomerBalance(id, "deduct");
        break;

      case "reset-password":
        resetCustomerPassword(id);
        break;

      case "toggle-customer":
        changeCustomerStatus(id, button.dataset.blocked === "true");
        break;

      case "select-customer":
        selectCustomer(id);
        break;

      case "select-service":
        selectService(id);
        break;

      case "select-order":
        selectOrder(id);
        break;

      case "export-csv":
        exportCustomers("csv");
        break;

      case "export-excel":
        exportCustomers("excel");
        break;
    }
  }
});


/* =====================================
   SELECT CUSTOMER
===================================== */

function selectCustomer(userId) {
  const user = adminState.users.find(
    item => Number(item.id) === Number(userId)
  );

  const form = document.querySelector("[data-edit-customer-form]");

  if (!user || !form) return;

  Object.entries(user).forEach(([key, value]) => {
    if (form.elements[key]) {
      form.elements[key].value = value ?? "";
    }
  });

  if (form.elements.user_id) {
    form.elements.user_id.value = user.id;
  }

  form.scrollIntoView({ behavior: "smooth", block: "center" });
}


/* =====================================
   SELECT ORDER
===================================== */

function selectOrder(orderId) {
  const order = adminState.orders.find(
    item => Number(item.id) === Number(orderId)
  );

  const form = document.querySelector("#admin-order-update-form");

  if (!order || !form) return;

  form.elements.order_id.value = order.id;
  form.elements.status.value = order.status || "Pending";
  form.elements.main_provider_order_id.value =
    order.main_provider_order_id || "";

  form.scrollIntoView({ behavior: "smooth", block: "center" });
}


/* =====================================
   ORDER UPDATE FORM
===================================== */

document.addEventListener("submit", event => {
  const form = event.target;

  if (!form.matches("#admin-order-update-form")) return;

  event.preventDefault();

  const formData = new FormData(form);

  updateOrder(
    formData.get("order_id"),
    formData.get("status"),
    formData.get("main_provider_order_id") || ""
  );
});


/* =====================================
   CUSTOMIZATION EVENT
===================================== */

document.addEventListener("change", event => {
  const input = event.target;

  if (input.matches("[data-customization-key]")) {
    saveCustomization(
      input.dataset.customizationKey,
      input.value
    );
  }
});


/* =====================================
   MAINTENANCE BUTTON
===================================== */

document.addEventListener("click", event => {
  if (event.target.closest("#save-maintenance-settings")) {
    saveMaintenanceSettings();
  }
});


/* =====================================
   INITIALIZATION
===================================== */

document.addEventListener("DOMContentLoaded", () => {
  if (adminState.token) {
    showAdminPage("dashboard");
    loadInitialAdminData();
  } else {
    showAdminPage("login");
  }
});
