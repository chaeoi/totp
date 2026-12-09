import { generateCode, InputError, makeAuthenticator, parseInput } from "./totp.mjs";
import { readClipboard, readImage } from "./qr.mjs";

const byId = (id) => document.getElementById(id);
const form = byId("secret-form");
const secret = byId("secret");
const generate = byId("generate");
const dropArea = byId("drop-area");
const choose = byId("choose");
const paste = byId("paste");
const filePicker = byId("qr-file");
const notice = byId("notice");
const empty = byId("empty");
const list = byId("entries");
const template = byId("entry-template");

const entries = new Set();
const pendingSaves = new Map();
let sessionWorker;
let nextSaveId = 1;
let nextName = 1;
let timerId;

function showNotice(message = "", error = false) {
  notice.textContent = message;
  notice.hidden = !message;
  notice.toggleAttribute("data-error", error);
}

function showEntryStatus(entry, message = "") {
  entry.status.textContent = message;
  entry.status.hidden = !message;
}

function updateControls() {
  generate.disabled = !secret.value.trim();
  list.hidden = !entries.size;
  empty.hidden = Boolean(entries.size);
}

function openSession() {
  try {
    sessionWorker = new SharedWorker(new URL("./session-worker.js?v=3", import.meta.url), {
      name: "totp-session",
      extendedLifetime: true,
    });
    sessionWorker.addEventListener("error", (event) => {
      event.preventDefault();
      sessionWorker = undefined;
      for (const complete of pendingSaves.values()) complete();
    });
    sessionWorker.port.onmessage = ({ data: { id, accounts: savedAccounts } }) => {
      if (id !== undefined) {
        pendingSaves.get(id)?.();
        return;
      }
      const firstNewCard = list.firstElementChild;
      for (const account of savedAccounts) addEntry(account, firstNewCard);

      if (firstNewCard && savedAccounts.length) {
        nextName = 1;
        for (const name of list.querySelectorAll("[data-unnamed]")) {
          name.textContent = "密钥 " + nextName++;
        }
      }
    };
  } catch {
    sessionWorker = undefined;
  }
}

function rememberAccount(account) {
  if (!sessionWorker) return;

  return new Promise((resolve) => {
    const id = nextSaveId++;
    // A cold worker can take time to start. An unavailable worker must not block code generation.
    const timeout = window.setTimeout(complete, 2500);
    function complete() {
      window.clearTimeout(timeout);
      pendingSaves.delete(id);
      resolve();
    }

    pendingSaves.set(id, complete);
    try {
      sessionWorker.port.postMessage({ id, account });
    } catch {
      complete();
    }
  });
}

function clockSeconds() {
  return Math.max(0, Math.floor(Date.now() / 1000));
}

function showCode(entry, value = "") {
  const middle = entry.digits / 2;
  const placeholder = "·".repeat(middle);
  entry.code.children[0].textContent = value ? value.slice(0, middle) : placeholder;
  entry.code.children[1].textContent = value ? value.slice(middle) : placeholder;
  entry.code.children[2].textContent = value ? value.split("").join(" ") : "正在计算验证码";
  entry.code.dataset.ready = String(Boolean(value));
  entry.copy.disabled = !value;
}

async function refreshEntry(entry, now) {
  const counter = Math.floor(now / entry.period);
  const seconds = entry.period - now % entry.period;

  if (entry.seconds !== seconds) {
    entry.seconds = seconds;
    entry.remaining.textContent = seconds + " 秒";
    entry.progress.value = seconds;
    entry.countdown.style.setProperty("--time", seconds / entry.period + "turn");
    entry.countdown.toggleAttribute("data-ending", seconds <= 5);
  }
  if (entry.counter === counter) return;

  entry.counter = counter;
  entry.value = "";
  showEntryStatus(entry);
  showCode(entry);
  try {
    const value = await generateCode(entry, counter);
    if (entries.has(entry) && entry.counter === counter &&
        Math.floor(clockSeconds() / entry.period) === counter) {
      entry.value = value;
      showCode(entry, value);
    }
  } catch {
    if (entries.has(entry) && entry.counter === counter) {
      showEntryStatus(entry, "无法计算验证码。请重新导入。");
    }
  }
}

function refreshAll() {
  const now = clockSeconds();
  for (const entry of entries) void refreshEntry(entry, now);
}

async function copyCode(entry) {
  const now = clockSeconds();
  if (!entry.value || entry.counter !== Math.floor(now / entry.period)) {
    void refreshEntry(entry, now);
    return;
  }
  const { value, counter } = entry;
  let message;
  try {
    await navigator.clipboard.writeText(value);
    message = "验证码已复制";
  } catch {
    message = "无法访问剪贴板。可选中验证码手动复制。";
  }
  if (entries.has(entry) && entry.counter === counter) showEntryStatus(entry, message);
}

function addEntry(authenticator, before = null) {
  const card = template.content.firstElementChild.cloneNode(true);
  const name = card.querySelector(".account-name");
  name.textContent = authenticator.label || "密钥 " + nextName++;
  name.toggleAttribute("data-unnamed", !authenticator.label);

  const entry = {
    ...authenticator,
    code: card.querySelector(".code"),
    copy: card.querySelector(".copy"),
    remaining: card.querySelector(".remaining"),
    countdown: card.querySelector(".countdown"),
    progress: card.querySelector("progress"),
    status: card.querySelector(".entry-status"),
  };
  entry.progress.max = entry.period;
  entry.copy.addEventListener("click", () => void copyCode(entry));

  entries.add(entry);
  list.insertBefore(card, before);
  updateControls();
  timerId ??= window.setInterval(refreshAll, 160);
  void refreshEntry(entry, clockSeconds());
}

async function importInputs(sources) {
  if (!sources.length) return;
  showNotice("正在读取…");
  updateControls();

  let added = 0;
  let failed = 0;
  let lastError = "";
  for (const read of sources) {
    try {
      const value = await read();
      const authenticator = await makeAuthenticator(parseInput(value));
      await rememberAccount(authenticator);
      addEntry(authenticator);
      added++;
    } catch (error) {
      failed++;
      lastError = error instanceof InputError ? error.message : "无法生成验证码。请重新导入。";
    }
  }

  if (!failed) {
    showNotice("已添加 " + added + " 个验证码。");
  } else if (sources.length === 1) {
    showNotice(lastError, true);
  } else {
    showNotice("已添加 " + added + " 个验证码，" + failed + " 张图片未能导入。" + lastError, true);
  }
  updateControls();
}

function importText(value) {
  secret.value = "";
  void importInputs([() => value]);
}

function importImages(files) {
  void importInputs(Array.from(files, (file) => () => readImage(file)));
}

if (globalThis.crypto?.subtle && window.jsQR) {
  openSession();
  secret.disabled = false;
  choose.disabled = false;
  paste.disabled = false;

  secret.addEventListener("input", updateControls);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    importText(secret.value);
  });

  choose.addEventListener("click", () => filePicker.click());
  paste.addEventListener("click", () => void importInputs([readClipboard]));
  filePicker.addEventListener("change", () => {
    importImages(filePicker.files);
    filePicker.value = "";
  });

  document.addEventListener("paste", (event) => {
    const { clipboardData } = event;
    if (!clipboardData) return;
    const images = Array.from(clipboardData.files).filter((file) => file.type.startsWith("image/"));
    if (images.length) {
      event.preventDefault();
      importImages(images);
    } else if (event.target === secret) {
      const value = clipboardData.getData("text/plain");
      if (value) {
        event.preventDefault();
        importText(value);
      }
    }
  });

  dropArea.addEventListener("dragover", (event) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    dropArea.toggleAttribute("data-dragging", true);
  });
  dropArea.addEventListener("dragleave", (event) => {
    if (!dropArea.contains(event.relatedTarget)) dropArea.removeAttribute("data-dragging");
  });
  dropArea.addEventListener("drop", (event) => {
    event.preventDefault();
    dropArea.removeAttribute("data-dragging");
    importImages(event.dataTransfer.files);
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshAll();
  });
} else {
  showNotice("请使用支持 Web Crypto 的现代浏览器，并通过 HTTPS 打开页面。", true);
}
