
"use strict";

/* =========================================
   SERAVYN CUSTOMER PANEL
   Main Customer JavaScript
========================================= */

const API_BASE = "/api";

const state = {
  token: localStorage.getItem("seravyn_token") || "",
  user: JSON.parse(localStorage.getItem("seravyn_user") || "null"),
  language: localStorage.getItem("seravyn_language") || "bn",
  theme: localStorage.getItem("seravyn_theme") || "light",
  services: [],
  settings: {},
  translations: {},
  currentPage: "dashboard"
};

/* =========================================
   API HELPER
========================================= */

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
    data = {};
  }

  if (response.status === 401 && state.token) {
    logout(false);
    throw new Error("আপনার সেশন শেষ হয়েছে। আবার লগইন করুন।");
  }

  if (!response.ok || data.success === false) {
    throw new Error(data.message || "অনুরোধটি সম্পন্ন করা যায়নি।");
  }

  return data;
}

function showMessage(message, type = "info") {
  let element = document.querySelector("#customer-alert");

  if (!element) {
    element = document.createElement("div");
    element.id = "customer-alert";
    element.className = "customer-alert";
    document.body.prepend(element);
  }

  element.textContent = message;
  element.dataset.type = type;
  element.hidden = false;

  window.clearTimeout(showMessage.timer);

  showMessage.timer = window.setTimeout(() => {
    element.hidden = true;
  }, 5000);
}

function getFormData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function formatMoney(amount) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2
  }).format(Number(amount || 0));
}

function formatDate(value) {
  if (!value) return "-";

  const date = new Date(String(value).replace(" ", "T"));

  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString();
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

/* =========================================
   PAGE NAVIGATION
========================================= */

function showPage(pageName) {
  state.currentPage = pageName;

  document.querySelectorAll("[data-page]").forEach(page => {
    page.hidden = page.dataset.page !== pageName;
  });

  document.querySelectorAll("[data-page-link]").forEach(link => {
    link.classList.toggle(
      "active",
      link.dataset.pageLink === pageName
    );
  });

  const protectedPages = [
    "dashboard",
    "orders",
    "wallet",
    "profile"
  ];

  if (protectedPages.includes(pageName) && !state.token) {
    showPage("login");
    return;
  }

  if (pageName === "dashboard") loadDashboard();
  if (pageName === "services") loadServices();
  if (pageName === "orders") loadOrders();
  if (pageName === "wallet") loadPaymentHistory();
  if (pageName === "profile") loadProfile();
}

/* =========================================
   AUTHENTICATION
========================================= */

function saveLogin(data) {
  state.token = data.token;
  state.user = data.user;

  localStorage.setItem("seravyn_token", state.token);
  localStorage.setItem("seravyn_user", JSON.stringify(state.user));

  updateUserInterface();
  showPage("dashboard");
  loadDashboard();
  loadServices();
  loadPaymentSettings();
  loadProfile();
}

async function login(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const values = getFormData(form);

  try {
    const data = await apiRequest("/auth/login", {
      method: "POST",
      body: JSON.stringify({
        identity: values.identity,
        username: values.identity,
        password: values.password
      })
    });

    saveLogin(data);
    form.reset();

    showMessage("সফলভাবে লগইন হয়েছে।", "success");
  } catch (error) {
    showMessage(error.message, "error");
  }
}

async function register(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const values = getFormData(form);

  if (values.password.length < 8) {
    showMessage("পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।", "error");
    return;
  }

  try {
    const data = await apiRequest("/auth/register", {
      method: "POST",
      body: JSON.stringify(values)
    });

    if (data.token) {
      saveLogin(data);
    } else {
      showPage("login");
      showMessage("রেজিস্ট্রেশন সফল হয়েছে। এবার লগইন করুন।", "success");
    }

    form.reset();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

function logout(showNotice = true) {
  state.token = "";
  state.user = null;

  localStorage.removeItem("seravyn_token");
  localStorage.removeItem("seravyn_user");

  updateUserInterface();
  showPage("login");

  if (showNotice) {
    showMessage("আপনি লগআউট হয়েছেন।", "success");
  }
}

function updateUserInterface() {
  const loggedIn = Boolean(state.token && state.user);

  document.querySelectorAll("[data-auth-required]").forEach(element => {
    element.hidden = !loggedIn;
  });

  document.querySelectorAll("[data-guest-only]").forEach(element => {
    element.hidden = loggedIn;
  });

  document.querySelectorAll("[data-user-name]").forEach(element => {
    element.textContent = state.user?.name || state.user?.username || "";
  });

  document.querySelectorAll("[data-user-balance]").forEach(element => {
    element.textContent = formatMoney(state.user?.balance || 0);
  });
}

/* =========================================
   DASHBOARD
========================================= */

async function loadDashboard() {
  if (!state.token) return;

  try {
    const [ordersData, profileData] = await Promise.all([
      apiRequest("/orders"),
      apiRequest("/profile")
    ]);

    const orders = ordersData.orders || [];

    state.user = {
      ...state.user,
      ...(profileData.user || profileData.profile || {})
    };

    localStorage.setItem("seravyn_user", JSON.stringify(state.user));
    updateUserInterface();

    const totalOrders = document.querySelector("#dashboard-total-orders");

    if (totalOrders) {
      totalOrders.textContent = orders.length;
    }

    const recentBody = document.querySelector("#recent-orders tbody");

    if (recentBody) {
      recentBody.innerHTML = orders.slice(0, 5).map(order => `
        <tr>
          <td>${escapeHTML(order.order_id)}</td>
          <td>${escapeHTML(order.service_name)}</td>
          <td>${escapeHTML(order.quantity)}</td>
          <td>${formatMoney(order.charge)}</td>
          <td>${escapeHTML(order.status)}</td>
        </tr>
      `).join("") || `
        <tr><td colspan="5">এখনও কোনো অর্ডার নেই।</td></tr>
      `;
    }
  } catch (error) {
    showMessage(error.message, "error");
  }
}

/* =========================================
   SERVICES
========================================= */

async function loadServices() {
  try {
    const data = await apiRequest("/services");

    state.services = data.services || [];

    renderServices();
    updateOrderServiceOptions();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

function renderServices() {
  const container = document.querySelector("#services-list");

  if (!container) return;

  container.innerHTML = state.services.map(service => `
    <div class="service-card">
      <h3>${escapeHTML(service.name)}</h3>
      <p>${escapeHTML(service.category)}</p>
      <p>${escapeHTML(service.description || "")}</p>
      <p>মূল্য: ${formatMoney(service.selling_price)} / 1000</p>
      <p>সর্বনিম্ন: ${escapeHTML(service.min_qty)}</p>
      <p>সর্বোচ্চ: ${escapeHTML(service.max_qty)}</p>
    </div>
  `).join("") || "<p>এখন কোনো সার্ভিস উপলব্ধ নেই।</p>";
}

function updateOrderServiceOptions() {
  const select = document.querySelector("#order-service");

  if (!select) return;

  const previousValue = select.value;

  select.innerHTML = `
    <option value="">সার্ভিস নির্বাচন করুন</option>
    ${state.services.map(service => `
      <option value="${escapeHTML(service.id)}">
        ${escapeHTML(service.name)} -
        ${formatMoney(service.selling_price)} / 1000
      </option>
    `).join("")}
  `;

  if (previousValue) {
    select.value = previousValue;
  }

  calculateOrderCharge();
}

function calculateOrderCharge() {
  const serviceSelect = document.querySelector("#order-service");
  const quantityInput = document.querySelector("#order-quantity");
  const chargeElement = document.querySelector("#order-charge");

  if (!serviceSelect || !quantityInput || !chargeElement) return;

  const service = state.services.find(
    item => String(item.id) === String(serviceSelect.value)
  );

  const quantity = Number(quantityInput.value || 0);

  if (!service || quantity <= 0) {
    chargeElement.textContent = formatMoney(0);
    return;
  }

  const charge = Number(service.selling_price) * quantity / 1000;

  chargeElement.textContent = formatMoney(charge);
}

async function submitOrder(event) {
  event.preventDefault();

  if (!state.token) {
    showPage("login");
    return;
  }

  const form = event.currentTarget;
  const values = getFormData(form);

  try {
    const data = await apiRequest("/orders", {
      method: "POST",
      body: JSON.stringify({
        service_id: values.service_id,
        link: values.link,
        quantity: Number(values.quantity)
      })
    });

    form.reset();
    calculateOrderCharge();

    showMessage(data.message || "অর্ডার সফলভাবে জমা হয়েছে।", "success");

    await loadDashboard();
    await loadOrders();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

/* =========================================
   ORDERS
========================================= */

async function loadOrders() {
  if (!state.token) return;

  try {
    const data = await apiRequest("/orders");
    const orders = data.orders || [];

    const tbody = document.querySelector("#orders-table tbody");

    if (!tbody) return;

    tbody.innerHTML = orders.map(order => `
      <tr>
        <td>${escapeHTML(order.order_id)}</td>
        <td>${escapeHTML(order.service_name)}</td>
        <td>${escapeHTML(order.link)}</td>
        <td>${escapeHTML(order.quantity)}</td>
        <td>${formatMoney(order.charge)}</td>
        <td>${escapeHTML(order.status)}</td>
        <td>${formatDate(order.created_at)}</td>
      </tr>
    `).join("") || `
      <tr><td colspan="7">কোনো অর্ডার পাওয়া যায়নি।</td></tr>
    `;
  } catch (error) {
    showMessage(error.message, "error");
  }
}

/* =========================================
   WALLET AND PAYMENTS
========================================= */

async function loadPaymentSettings() {
  try {
    const data = await apiRequest("/settings/public");

    state.settings = data.settings || {};

    const upi = document.querySelector("#payment-upi-id");
    const minimum = document.querySelector("#min-add-funds");
    const maximum = document.querySelector("#max-add-funds");

    if (upi) upi.textContent = state.settings.upi_id || "-";

    if (minimum) {
      minimum.textContent = formatMoney(state.settings.min_add_funds);
    }

    if (maximum) {
      maximum.textContent = formatMoney(state.settings.max_add_funds);
    }

    applyWebsiteSettings(data);
  } catch (error) {
    showMessage(error.message, "error");
  }
}

async function addFunds(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const values = getFormData(form);

  try {
    const data = await apiRequest("/payments/add", {
      method: "POST",
      body: JSON.stringify({
        amount: Number(values.amount),
        utr: values.utr
      })
    });

    form.reset();

    showMessage(
      data.message || "Add Funds অনুরোধ জমা হয়েছে।",
      "success"
    );

    loadPaymentHistory();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

async function loadPaymentHistory() {
  if (!state.token || !state.user?.id) return;

  try {
    const data = await apiRequest(`/payments/user/${state.user.id}`);
    const payments = data.payments || [];

    const tbody = document.querySelector("#payment-history tbody");

    if (!tbody) return;

    tbody.innerHTML = payments.map(payment => `
      <tr>
        <td>${formatMoney(payment.amount)}</td>
        <td>${escapeHTML(payment.utr)}</td>
        <td>${escapeHTML(payment.status)}</td>
        <td>${formatDate(payment.created_at)}</td>
      </tr>
    `).join("") || `
      <tr><td colspan="4">কোনো পেমেন্ট রেকর্ড নেই।</td></tr>
    `;
  } catch (error) {
    showMessage(error.message, "error");
  }
}

/* =========================================
   PROFILE
========================================= */

async function loadProfile() {
  if (!state.token) return;

  try {
    const data = await apiRequest("/profile");
    const user = data.user || data.profile || {};

    state.user = { ...state.user, ...user };

    localStorage.setItem("seravyn_user", JSON.stringify(state.user));
    updateUserInterface();

    const form = document.querySelector("#profile-form");

    if (form) {
      ["name", "username", "email", "mobile"].forEach(field => {
        if (form.elements[field]) {
          form.elements[field].value = user[field] || "";
        }
      });
    }
  } catch (error) {
    showMessage(error.message, "error");
  }
}

async function updateProfile(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const values = getFormData(form);

  try {
    const data = await apiRequest("/profile", {
      method: "PUT",
      body: JSON.stringify({
        name: values.name,
        username: values.username,
        mobile: values.mobile
      })
    });

    if (data.user) {
      state.user = { ...state.user, ...data.user };

      localStorage.setItem(
        "seravyn_user",
        JSON.stringify(state.user)
      );
    }

    showMessage(data.message || "প্রোফাইল আপডেট হয়েছে।", "success");

    loadProfile();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

/* =========================================
   FORGOT PASSWORD OTP
========================================= */

async function requestForgotPasswordOtp(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const values = getFormData(form);

  try {
    const data = await apiRequest("/auth/forgot-password/request-otp", {
      method: "POST",
      body: JSON.stringify({
        email: values.email
      })
    });

    const section = document.querySelector("#forgot-otp-section");

    if (section) section.hidden = false;

    showMessage(
      data.message || "আপনার Gmail-এ OTP পাঠানো হয়েছে।",
      "success"
    );
  } catch (error) {
    showMessage(error.message, "error");
  }
}

async function verifyForgotPasswordOtp(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const values = getFormData(form);

  const requestForm = document.querySelector("#forgot-password-form");
  const email = requestForm?.elements.email?.value || values.email;

  try {
    const data = await apiRequest("/auth/forgot-password/verify-otp", {
      method: "POST",
      body: JSON.stringify({
        email,
        otp: values.otp,
        new_password: values.new_password
      })
    });

    form.reset();
    requestForm?.reset();

    const section = document.querySelector("#forgot-otp-section");

    if (section) section.hidden = true;

    showPage("login");

    showMessage(
      data.message || "পাসওয়ার্ড পরিবর্তন হয়েছে। এখন লগইন করুন।",
      "success"
    );
  } catch (error) {
    showMessage(error.message, "error");
  }
}

/* =========================================
   CHANGE PASSWORD OTP
========================================= */

async function requestPasswordChangeOtp(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const values = getFormData(form);

  try {
    const data = await apiRequest(
      "/profile/request-password-change-otp",
      {
        method: "POST",
        body: JSON.stringify({
          current_password: values.current_password
        })
      }
    );

    const section = document.querySelector("#password-otp-section");

    if (section) section.hidden = false;

    showMessage(
      data.message || "আপনার নিবন্ধিত Gmail-এ OTP পাঠানো হয়েছে।",
      "success"
    );
  } catch (error) {
    showMessage(error.message, "error");
  }
}

async function verifyPasswordChangeOtp(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const values = getFormData(form);

  try {
    const data = await apiRequest(
      "/profile/verify-password-change-otp",
      {
        method: "POST",
        body: JSON.stringify({
          otp: values.otp,
          new_password: values.new_password
        })
      }
    );

    form.reset();

    document.querySelector("#change-password-form")?.reset();

    const section = document.querySelector("#password-otp-section");

    if (section) section.hidden = true;

    showMessage(
      data.message || "পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে।",
      "success"
    );
  } catch (error) {
    showMessage(error.message, "error");
  }
}

/* =========================================
   CHANGE EMAIL OTP
========================================= */

async function requestEmailChangeOtp(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const values = getFormData(form);

  try {
    const data = await apiRequest(
      "/profile/request-email-change-otp",
      {
        method: "POST",
        body: JSON.stringify({
          new_email: values.new_email || values.email
        })
      }
    );

    const section = document.querySelector("#email-otp-section");

    if (section) section.hidden = false;

    showMessage(
      data.message || "নতুন Gmail ঠিকানায় OTP পাঠানো হয়েছে।",
      "success"
    );
  } catch (error) {
    showMessage(error.message, "error");
  }
}

async function verifyEmailChangeOtp(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const values = getFormData(form);

  const requestForm = document.querySelector("#email-change-form");

  const newEmail =
    requestForm?.elements.new_email?.value ||
    requestForm?.elements.email?.value ||
    values.new_email;

  try {
    const data = await apiRequest(
      "/profile/verify-email-change-otp",
      {
        method: "POST",
        body: JSON.stringify({
          new_email: newEmail,
          otp: values.otp
        })
      }
    );

    form.reset();
    requestForm?.reset();

    const section = document.querySelector("#email-otp-section");

    if (section) section.hidden = true;

    showMessage(
      data.message || "Gmail ঠিকানা সফলভাবে পরিবর্তন হয়েছে।",
      "success"
    );

    loadProfile();
  } catch (error) {
    showMessage(error.message, "error");
  }
}

/* =========================================
   LANGUAGE
========================================= */

async function loadLanguage(language = state.language) {
  try {
    const data = await apiRequest(`/languages/${language}`);

    state.language = language;
    state.translations = data.translations || {};

    localStorage.setItem("seravyn_language", language);

    document.querySelectorAll("[data-language]").forEach(select => {
      select.value = language;
    });

    document.querySelectorAll("[data-i18n]").forEach(element => {
      const key = element.dataset.i18n;

      if (state.translations[key] !== undefined) {
        element.textContent = state.translations[key];
      }
    });
  } catch (error) {
    console.error("Language loading failed:", error);
  }
}

/* =========================================
   THEME
========================================= */

function applyTheme(theme) {
  state.theme = theme === "dark" ? "dark" : "light";

  localStorage.setItem("seravyn_theme", state.theme);

  document.documentElement.dataset.theme = state.theme;

  document.body.classList.toggle(
    "dark-mode",
    state.theme === "dark"
  );

  document.querySelectorAll("[data-theme]").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.theme === state.theme
    );
  });
}

/* =========================================
   WEBSITE SETTINGS AND MAINTENANCE
========================================= */

function applyWebsiteSettings(data) {
  const settings = data.settings || {};
  const maintenance = data.maintenance || {};

  const maintenanceEnabled =
    maintenance.enabled === true ||
    maintenance.enabled === 1 ||
    settings.maintenance_mode === true ||
    settings.maintenance_mode === 1;

  const maintenanceScreen = document.querySelector("#maintenance-screen");
  const mainWebsite = document.querySelector("#main-website");

  if (maintenanceScreen && mainWebsite) {
    maintenanceScreen.hidden = !maintenanceEnabled;
    mainWebsite.hidden = maintenanceEnabled;
  }

  if (maintenanceEnabled) {
    const message = document.querySelector("#maintenance-message");

    if (message) {
      message.textContent =
        maintenance.message ||
        settings.maintenance_message ||
        "ওয়েবসাইটটি সাময়িক রক্ষণাবেক্ষণের কাজের জন্য বন্ধ রয়েছে। অনুগ্রহ করে পরে আবার চেষ্টা করুন।";
    }

    return;
  }

  const websiteName = document.querySelector("#website-name");
  const websiteLogo = document.querySelector("#website-logo");
  const footerText = document.querySelector("#footer-text");

  if (websiteName && settings.panel_name) {
    websiteName.textContent = settings.panel_name;
  }

  if (websiteLogo && settings.logo) {
    websiteLogo.src = settings.logo;
    websiteLogo.hidden = false;
  }

  if (footerText && settings.footer_text) {
    footerText.textContent = settings.footer_text;
  }

  if (settings.browser_title) {
    document.title = settings.browser_title;
  }

  const favicon = document.querySelector('link[rel="icon"]');

  if (favicon && settings.favicon) {
    favicon.href = settings.favicon;
  }

  const notice = document.querySelector("#global-notice");

  if (notice) {
    notice.textContent = settings.notice || "";
    notice.hidden = !settings.notice;
  }

  const whatsapp = document.querySelector("#whatsapp-support");

  if (whatsapp) {
    const number = String(settings.whatsapp || "").replace(/\D/g, "");

    if (number) {
      whatsapp.href = `https://wa.me/${number}`;
      whatsapp.hidden = false;
    } else {
      whatsapp.hidden = true;
    }
  }

  applyPublicCustomizations(data.customizations || {});
}

/* =========================================
   CUSTOMIZATION DISPLAY
========================================= */

function applyPublicCustomizations(customizations = {}) {
  function parseCustomization(value) {
    if (!value) return {};

    if (typeof value === "object") return value;

    try {
      return JSON.parse(value);
    } catch {
      return {};
    }
  }

  const footerData = parseCustomization(customizations.footer);
  const whatsappData = parseCustomization(
    customizations.whatsapp_button
  );
  const headerData = parseCustomization(customizations.header);

  const footerText = document.querySelector("#footer-text");

  if (footerText && footerData.text) {
    footerText.textContent = footerData.text;
  }

  const whatsappButton = document.querySelector("#whatsapp-support");

  if (whatsappButton) {
    if (
      whatsappData.visible === false ||
      whatsappData.show === false
    ) {
      whatsappButton.hidden = true;
    }

    if (whatsappData.text) {
      whatsappButton.textContent = whatsappData.text;
    }
  }

  const websiteLogo = document.querySelector("#website-logo");

  if (websiteLogo && headerData.logo) {
    websiteLogo.src = headerData.logo;
  }
}

/* =========================================
   EVENT LISTENERS
========================================= */

function setupEventListeners() {
  document.querySelector("#login-form")?.addEventListener(
    "submit",
    login
  );

  document.querySelector("#register-form")?.addEventListener(
    "submit",
    register
  );

  document.querySelector("#forgot-password-form")?.addEventListener(
    "submit",
    requestForgotPasswordOtp
  );

  document.querySelector("#forgot-verify-form")?.addEventListener(
    "submit",
    verifyForgotPasswordOtp
  );

  document.querySelector("#order-form")?.addEventListener(
    "submit",
    submitOrder
  );

  document.querySelector("#add-funds-form")?.addEventListener(
    "submit",
    addFunds
  );

  document.querySelector("#profile-form")?.addEventListener(
    "submit",
    updateProfile
  );

  document.querySelector("#change-password-form")?.addEventListener(
    "submit",
    requestPasswordChangeOtp
  );

  document.querySelector("#password-verify-form")?.addEventListener(
    "submit",
    verifyPasswordChangeOtp
  );

  document.querySelector("#email-change-form")?.addEventListener(
    "submit",
    requestEmailChangeOtp
  );

  document.querySelector("#email-verify-form")?.addEventListener(
    "submit",
    verifyEmailChangeOtp
  );

  document.querySelector("#order-service")?.addEventListener(
    "change",
    calculateOrderCharge
  );

  document.querySelector("#order-quantity")?.addEventListener(
    "input",
    calculateOrderCharge
  );

  document.querySelectorAll("[data-page-link]").forEach(link => {
    link.addEventListener("click", event => {
      event.preventDefault();
      showPage(link.dataset.pageLink);
    });
  });

  document.querySelectorAll("[data-language]").forEach(select => {
    select.addEventListener("change", event => {
      loadLanguage(event.target.value);
    });
  });

  document.querySelectorAll("[data-theme]").forEach(button => {
    button.addEventListener("click", () => {
      applyTheme(button.dataset.theme);
    });
  });

  document.querySelectorAll("[data-logout]").forEach(button => {
    button.addEventListener("click", () => logout());
  });

  document.querySelectorAll("[data-show-page]").forEach(button => {
    button.addEventListener("click", () => {
      showPage(button.dataset.showPage);
    });
  });
}

/* =========================================
   INITIALIZATION
========================================= */

async function initializeCustomerPanel() {
  applyTheme(state.theme);

  setupEventListeners();
  updateUserInterface();

  await loadPaymentSettings();
  await loadLanguage(state.language);

  if (state.token) {
    showPage("dashboard");

    await Promise.all([
      loadDashboard(),
      loadServices(),
      loadOrders(),
      loadPaymentHistory(),
      loadProfile()
    ]);
  } else {
    showPage("login");
    await loadServices();
  }
}

document.addEventListener(
  "DOMContentLoaded",
  initializeCustomerPanel
);
