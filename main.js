process.on("uncaughtException", (error) => {
  console.error("Uncaught error:", error);
});

process.on("unhandledRejection", (error) => {
  console.error("Unhandled rejection:", error);
});

const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  protocol,
  Notification,
  Tray,
  Menu,
  nativeImage,
} = require("electron");
const { autoUpdater } = require("electron-updater");
const crypto = require("crypto");
const sharp = require("sharp");

const fs = require("fs");
const path = require("path");

let mainWindow = null;
let isQuitting = false;
let tray = null;

let tasksCache = [];
let tagsCache = [];
let settingsCache = {};

const checkUpdatesEvery = 60 * 60 * 1000; // every hour

const APP_USER_MODEL_ID = app.isPackaged
  ? "com.rafscarlet.calendartasks"
  : "com.rafscarlet.calendartasks.dev";

if (process.platform === "win32") {
  app.setAppUserModelId(APP_USER_MODEL_ID);
}

function ensureUserDataFolder() {
  const dir = app.getPath("userData");

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

// Notification checkpoint (last time reminders were checked)
function getNotificationCheckpointFilePath() {
  return path.join(app.getPath("userData"), "notification-checkpoint.json");
}

function readNotificationCheckpoint() {
  const filePath = getNotificationCheckpointFilePath();

  if (!fs.existsSync(filePath)) {
    return null;
  }

  try {
    const payload = JSON.parse(fs.readFileSync(filePath, "utf8"));

    return typeof payload?.lastCheckAt === "string" ? payload.lastCheckAt : null;
  } catch (error) {
    console.error("Failed to read notification-checkpoint.json:", error);
    return null;
  }
}

function saveNotificationCheckpoint(lastCheckAt) {
  fs.writeFileSync(
    getNotificationCheckpointFilePath(),
    JSON.stringify({ lastCheckAt }, null, 2),
  );
}

// Tasks
function getTasksFilePath() {
  return path.join(app.getPath("userData"), "tasks.json");
}

function readTasks() {
  const filePath = getTasksFilePath();

  if (!fs.existsSync(filePath)) {
    return [];
  }

  try {
    const payload = JSON.parse(fs.readFileSync(filePath, "utf8"));

    return Array.isArray(payload) ? payload : (payload.tasks ?? []);
  } catch (error) {
    console.error("Failed to read tasks.json:", error);
    return [];
  }
}

function saveTasks(tasks = tasksCache) {
  tasksCache = tasks;
  fs.writeFileSync(
    getTasksFilePath(),
    JSON.stringify({ tasks: tasksCache }, null, 2),
  );
}

ipcMain.handle("app:getVersion", () => {
  return app.getVersion();
});

//// Updater status ////

// Single source of truth for the update state; the renderer only mirrors it.
let updateStatus = { state: app.isPackaged ? "idle" : "disabled" };

function setUpdateStatus(status) {
  updateStatus = status;
  mainWindow?.webContents.send("updater:status", updateStatus);
}

// Busy states: starting another check here would be pointless or would restart a download.
const UPDATE_BUSY_STATES = ["checking", "downloading", "downloaded"];

async function runUpdateCheck() {
  if (!app.isPackaged || UPDATE_BUSY_STATES.includes(updateStatus.state)) {
    return updateStatus;
  }
  try {
    await autoUpdater.checkForUpdates();
  } catch (error) {
    setUpdateStatus({ state: "error", message: String(error?.message ?? error) });
  }
  return updateStatus;
}

ipcMain.handle("updater:get-status", () => updateStatus);
ipcMain.handle("updater:check", () => runUpdateCheck());

ipcMain.handle("notifications:supported", () => {
  return Notification.isSupported();
});

ipcMain.handle("notifications:get-checkpoint", () => {
  return readNotificationCheckpoint();
});

ipcMain.on("notifications:set-checkpoint", (_event, lastCheckAt) => {
  if (typeof lastCheckAt === "string") {
    saveNotificationCheckpoint(lastCheckAt);
  }
});

ipcMain.handle("tasks:load", () => {
  tasksCache = readTasks();
  return tasksCache;
});

// Notifications

ipcMain.handle("show-notification", (_, title, body, taskId) => {
  const notification = new Notification({
    title,
    body,
  })

  notification.on("click", async () => {
    if (!mainWindow) {
      return; 
    }

    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }

    mainWindow.show();
    mainWindow.focus();

    if (process.platform ==="win32") {
      const badgeIcon = await createBadgeIcon();
      mainWindow.setOverlayIcon(badgeIcon, `${tasksCache.length} unread reminders`);
    }

    mainWindow.webContents.send("notification-clicked", taskId);

  });

  notification.show();
});

// Notification Badge
async function createBadgeIcon() {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg"
      width="16" height="16" viewBox="0 0 16 16">
      <circle cx="8" cy="8" r="7" fill="#e53935"/>
    </svg>
  `;

  const pngBuffer = await sharp(Buffer.from(svg)).png().toBuffer();

  return nativeImage.createFromBuffer(pngBuffer);
}

ipcMain.handle("set-unread-badge", async (_, count) => {
  const badgeCount = Number.isFinite(count) ? Math.max(0, count) : 0;

  if (mainWindow && process.platform === "win32") {
    if (badgeCount > 0) {
      const badgeIcon = await createBadgeIcon();

      mainWindow.setOverlayIcon(badgeIcon, `${badgeCount} unread reminders`);
    } else {
      mainWindow.setOverlayIcon(null, "");
    }
  }

  if (process.platform === "darwin" || process.platform === "linux") {
    app.setBadgeCount(badgeCount);
  }

  if (tray) {
    tray.setToolTip(
      badgeCount > 0
        ? `Calendar Tasks App - ${badgeCount} unread reminders`
        : "Calendar Tasks App",
    );
  }

  return true;
});

ipcMain.on("tasks:save", (_event, tasks) => {
  saveTasks(Array.isArray(tasks) ? tasks : []);
});

// Tags
function getTagsFilePath() {
  return path.join(app.getPath("userData"), "tags.json");
}

function readTags() {
  const filePath = getTagsFilePath();

  if (!fs.existsSync(filePath)) {
    return [];
  }
  try {
    const payload = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return Array.isArray(payload) ? payload : (payload.tags ?? []);
  } catch (error) {
    console.error("Failed to read tags.json:", error);
    return [];
  }
}

function saveTags(tags = tagsCache) {
  tagsCache = tags;
  fs.writeFileSync(
    getTagsFilePath(),
    JSON.stringify({ tags: tagsCache }, null, 2),
  );
}

ipcMain.handle("tags:load", () => {
  tagsCache = readTags();
  return tagsCache;
});

ipcMain.on("tags:save", (_event, tags) => {
  saveTags(Array.isArray(tags) ? tags : []);
});

// Icons

function getIconsFolderPath() {
  return path.join(app.getPath("userData"), "icons");
}

ipcMain.handle("upload-image", async () => {
  const result = await dialog.showOpenDialog({
    properties: ["openFile"],
    filters: [
      {
        name: "Images",
        extensions: ["png", "jpg", "jpeg", "svg"],
      },
    ],
  });

  if (result.canceled) {
    return null;
  }

  const sourcePath = result.filePaths[0];

  const iconsFolder = getIconsFolderPath();

  if (!fs.existsSync(iconsFolder)) {
    fs.mkdirSync(iconsFolder, { recursive: true });
  }

  const extension = path.extname(sourcePath);
  const filename = `${crypto.randomUUID()}${extension}`;

  const destinationPath = path.join(iconsFolder, filename);

  fs.copyFileSync(sourcePath, destinationPath);

  return filename;
});

ipcMain.handle("list-images", () => {
  const iconsFolder = getIconsFolderPath();

  if (!fs.existsSync(iconsFolder)) {
    return [];
  }

  const files = fs.readdirSync(iconsFolder)
    .filter((file) => {
      const ext = path.extname(file).toLowerCase();
      return [".png", ".jpg", ".jpeg", ".svg"].includes(ext);
    });

  return files;
});

ipcMain.handle("delete-image", (_, filename) => {
  const iconsFolder = getIconsFolderPath();
  const filePath = path.join(iconsFolder, filename);

  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
    return true;
  }

  return false;
});

// Settings
function getSettingsFilePath() {
  return path.join(app.getPath("userData"), "settings.json");
}

function readSettings() {
  const filePath = getSettingsFilePath();

  if (!fs.existsSync(filePath)) {
    return {};
  }

  try {
    const payload = JSON.parse(fs.readFileSync(filePath, "utf8"));

    return typeof payload === "object" && payload !== null ? payload : {};
  } catch (error) {
    console.error("Failed to read settings.json:", error);
    return {};
  }
}

function saveSettings(settings = settingsCache) {
  settingsCache = settings;
  fs.writeFileSync(
    getSettingsFilePath(),
    JSON.stringify(settingsCache, null, 2),
  );
}

function setLaunchAtStartup(enabled) {
  if (process.platform !== "win32") {
    return;
  }

  app.setLoginItemSettings({
    openAtLogin: Boolean(enabled),
    path: process.execPath,
    args: app.isPackaged ? [] : [app.getAppPath()],
  });
}

function getAppIconPath() {
  return [
    path.join(__dirname, "src", "assets", "icon.ico"),
    path.join(__dirname, "dist", "calendar-tasks", "assets", "icon.ico"),
    path.join(__dirname, "dist", "calendar-tasks", "browser", "assets", "icon.ico"),
  ].find((filePath) => fs.existsSync(filePath));
}

ipcMain.handle("settings:load", () => {
  settingsCache = readSettings();
  return settingsCache;
});

ipcMain.on("settings:save", (_event, settings) => {
  const nextSettings =
    typeof settings === "object" && settings !== null ? settings : {};

  saveSettings(nextSettings);
  setLaunchAtStartup(nextSettings.launchAtStartup);
});

// window

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 1000,
    minWidth: 800,
    minHeight: 700,
    show: false,
    icon: getAppIconPath(),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow = win;

  if (process.platform === "win32" && app.isPackaged) {
    win.setAppDetails({
      appId: APP_USER_MODEL_ID,
      appIconPath: process.execPath,
      appIconIndex: 0,
      relaunchCommand: `"${process.execPath}"`,
      relaunchDisplayName: "Calendar Tasks",
    });
  }

  win.once("ready-to-show", () => {
    win.maximize();
    win.show();
  });

  win.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      win.hide();
    }
  });

  win.webContents.on("will-navigate", (event, url) => {
    if (url !== win.webContents.getURL()) {
      event.preventDefault();
      // Only hand web links to the OS; other schemes (file:, ms-settings:, ...)
      // could launch local programs.
      if (/^https?:\/\//i.test(url)) {
        shell.openExternal(url);
      } else {
        console.warn("Blocked navigation to non-web URL:", url);
      }
    }
  });

  const devServerUrl = process.env.ELECTRON_START_URL;

  if (devServerUrl) {
    win.loadURL(devServerUrl);
    return;
  }

  const candidatePaths = [
    path.join(__dirname, "dist", "calendar-tasks", "browser", "index.html"),
    path.join(__dirname, "dist", "calendar-tasks", "index.html"),
    path.join(__dirname, "index.html"),
  ];
  const appPath = candidatePaths.find((candidatePath) =>
    fs.existsSync(candidatePath),
  );

  if (appPath) {
    win.loadFile(appPath);
    return;
  }

  win.loadURL(
    "data:text/html,<h1>Angular build not found</h1><p>Run npm run build or npm run dev.</p>",
  );
}

function setupAutoUpdater() {
  if (!app.isPackaged) {
    console.log("Updater disabled in development");
    return;
  }
  autoUpdater.on("checking-for-update", () => {
    console.log("Checking for updates...");
    setUpdateStatus({ state: "checking" });
  });

  autoUpdater.on("update-available", (info) => {
    console.log("Update available:", info.version);
    setUpdateStatus({ state: "downloading", version: info.version, percent: 0 });
  });

  autoUpdater.on("download-progress", (progress) => {
    setUpdateStatus({
      ...updateStatus,
      state: "downloading",
      percent: Math.round(progress.percent),
    });
  });

  autoUpdater.on("update-not-available", () => {
    console.log("No update available");
    setUpdateStatus({ state: "up-to-date", checkedAt: Date.now() });
  });

  autoUpdater.on("update-downloaded", (info) => {
    console.log("UPDATE DOWNLOADED EVENT FIRED");
    setUpdateStatus({ state: "downloaded", version: info.version });

    dialog
      .showMessageBox({
        type: "info",
        title: "Update ready",
        message: "A new version has been downloaded.",
        detail: "The application will restart to install the update.",
      })
      .then(() => {
        autoUpdater.quitAndInstall();
      });
  });

  autoUpdater.on("error", (error) => {
    console.error("Update error:", error);
    setUpdateStatus({ state: "error", message: error?.message ?? String(error) });
  });

  runUpdateCheck();

  setInterval(() => {
    runUpdateCheck();
  }, checkUpdatesEvery);
}

//// Tray ////

function createTray() {
  const iconPath = getAppIconPath();

  if(!iconPath) {
    console.error("Tray icon not found in any of the expected paths.");
    return;
  }

  tray = new Tray(iconPath);
  tray.setToolTip("Calendar Tasks App");

  const contextMenu = Menu.buildFromTemplate([
    {
      label: "Open",
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    // {
    //   type: "separator"
    // },
    {
      label: "Quit",
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);

  tray.on("double-click", () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

////////////// APP //////////////

protocol.registerSchemesAsPrivileged([
  {
    scheme: "app-icon",
    privileges: {
      secure: true,
      supportFetchAPI: true,
      bypassCSP: true,
    },
  },
]);

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    ensureUserDataFolder();
    setLaunchAtStartup(readSettings().launchAtStartup);

    protocol.handle("app-icon", (request) => {
      const filename = decodeURIComponent(request.url.replace("app-icon://", ""));

      const iconPath = path.join(app.getPath("userData"), "icons", filename);

      return require("electron").net.fetch(`file://${iconPath}`);
    });

    createWindow();
    createTray();

    setupAutoUpdater();
  });

  app.on("before-quit", () => {
    isQuitting = true;
  });
}
