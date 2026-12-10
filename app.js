(() => {
  const cfg = window.ARCHIVE_CONFIG || {};
  const configured = cfg.supabaseUrl && cfg.supabaseAnonKey &&
    !cfg.supabaseUrl.includes("PASTE_") && !cfg.supabaseAnonKey.includes("PASTE_");
  const $ = (id) => document.getElementById(id);
  const screens = ["setup-screen", "login-screen", "archive-screen"];
  let supabase = null;
  let activeFolder = null;
  let pendingTarget = null;
  let folders = [];
  let documents = [];
  const folderGrants = new Set();
  const documentGrants = new Set();

  function showScreen(id) {
    screens.forEach(s => $(s).classList.toggle("hidden", s !== id));
  }
  function status(text) { $("session-status").textContent = text; }
  function errorText(err) { return err?.message || "An unexpected error occurred."; }

  if (!configured || !window.supabase?.createClient) {
    showScreen("setup-screen");
    status("NOT CONFIGURED");
    return;
  }
  supabase = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);

  async function init() {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) await enterArchive();
    else { showScreen("login-screen"); status("OFFLINE"); }
  }

  $("login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.submitter;
    button.disabled = true;
    $("login-message").textContent = "AUTHENTICATING...";
    const email = $("login-email").value.trim();
    const password = $("login-password").value;
    const { error } = await supabase.auth.signInWithPassword({
  email: "databank_user@archive.local",
  password: password
});
    button.disabled = false;
    if (error) { $("login-message").textContent = "ACCESS DENIED: " + errorText(error); return; }
    $("login-message").textContent = "";
    await enterArchive();
  });

  $("logout-button").addEventListener("click", async () => {
    await supabase.auth.signOut();
    folderGrants.clear(); documentGrants.clear();
    activeFolder = null;
    status("OFFLINE");
    $("document-area").classList.add("hidden");
    showScreen("login-screen");
  });

  async function enterArchive() {
    status("SESSION ACTIVE");
    showScreen("archive-screen");
    $("folder-list").innerHTML = '<p class="muted">READING DIRECTORY INDEX...</p>';
    const { data, error } = await supabase.from("archive_folders")
      .select("id, code, title, description, sort_order").order("sort_order");
    if (error) {
      $("folder-list").textContent = "DIRECTORY ERROR: " + errorText(error);
      return;
    }
    folders = data || [];
    renderFolders();
  }

  function renderFolders() {
    $("folder-list").innerHTML = "";
    folders.forEach(folder => {
      const unlocked = folderGrants.has(folder.id);
      const card = document.createElement("button");
      card.type = "button";
      card.className = "folder-card";
      card.style.textAlign = "left";
      card.style.width = "100%";
      card.style.margin = "0";
      card.style.background = "var(--panel)";
      card.style.color = "var(--green)";
      card.innerHTML = `<div><div class="folder-name">${escapeHtml(folder.code)} // ${escapeHtml(folder.title)}</div><div class="folder-meta">${escapeHtml(folder.description || "NO DESCRIPTION AVAILABLE")}</div></div><span class="state ${unlocked ? "open" : ""}">${unlocked ? "UNLOCKED" : "CODE REQUIRED"}</span>`;
      card.addEventListener("click", () => unlocked ? openFolder(folder) : requestCode("folder", folder.id, folder.title));
      $("folder-list").appendChild(card);
    });
    if (!folders.length) $("folder-list").innerHTML = '<p class="muted">NO DIRECTORY ENTRIES FOUND. ADD FOLDERS IN THE DATABASE.</p>';
  }

  async function openFolder(folder) {
    activeFolder = folder;
    $("current-folder-label").textContent = folder.code;
    $("current-folder-name").textContent = folder.title;
    $("current-folder-description").textContent = folder.description || "";
    $("document-area").classList.remove("hidden");
    $("document-list").innerHTML = '<p class="muted">LOADING FILE INDEX...</p>';
    const { data, error } = await supabase.from("archive_documents")
      .select("id, folder_id, code, title, description, storage_path, sort_order")
      .eq("folder_id", folder.id).order("sort_order");
    if (error) { $("document-list").textContent = "FILE INDEX ERROR: " + errorText(error); return; }
    documents = data || [];
    renderDocuments();
    $("document-area").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderDocuments() {
    $("document-list").innerHTML = "";
    documents.forEach(doc => {
      const unlocked = documentGrants.has(doc.id);
      const row = document.createElement("div");
      row.className = "document-card";
      const info = document.createElement("div");
      info.innerHTML = `<div class="folder-name">${escapeHtml(doc.code)} // ${escapeHtml(doc.title)}</div><div class="doc-meta">${escapeHtml(doc.description || "NO DESCRIPTION AVAILABLE")}</div>`;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = unlocked ? "OPEN FILE" : "UNLOCK FILE";
      btn.className = unlocked ? "" : "locked";
      btn.addEventListener("click", () => unlocked ? openDocument(doc) : requestCode("document", doc.id, doc.title));
      row.append(info, btn);
      $("document-list").appendChild(row);
    });
    if (!documents.length) $("document-list").innerHTML = '<p class="muted">NO FILES INDEXED IN THIS DIRECTORY.</p>';
  }

  $("back-button").addEventListener("click", () => {
    $("document-area").classList.add("hidden");
    activeFolder = null;
  });

  function requestCode(type, id, title) {
    pendingTarget = { type, id };
    $("access-title").textContent = title.toUpperCase();
    $("access-description").textContent = type === "folder"
      ? "This directory is restricted. Enter its access code."
      : "This document is restricted. Enter its access code.";
    $("access-code").value = "";
    $("access-message").textContent = "";
    $("access-dialog").showModal();
    $("access-code").focus();
  }

  $("access-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!pendingTarget) return;
    const button = event.submitter;
    button.disabled = true;
    $("access-message").textContent = "VERIFYING CREDENTIAL...";
    const { data, error } = await supabase.rpc("unlock_archive_item", {
      p_target_type: pendingTarget.type,
      p_target_id: pendingTarget.id,
      p_access_code: $("access-code").value
    });
    button.disabled = false;
    if (error || !data) {
      $("access-message").textContent = "ACCESS DENIED. INVALID CODE.";
      return;
    }
    const grantedTarget = pendingTarget;
    if (grantedTarget.type === "folder") folderGrants.add(grantedTarget.id);
    else documentGrants.add(grantedTarget.id);
    $("access-dialog").close();
    pendingTarget = null;
    renderFolders();
    if (grantedTarget.type === "folder") {
      const folder = folders.find(f => f.id === grantedTarget.id);
      if (folder) await openFolder(folder);
    } else {
      renderDocuments();
    }
  });

  async function openDocument(doc) {
    const { data, error } = await supabase.storage.from("archive-files").createSignedUrl(doc.storage_path, 90);
    if (error || !data?.signedUrl) {
      alert("FILE RETRIEVAL FAILED: " + errorText(error));
      return;
    }
    window.open(data.signedUrl, "_blank", "noopener");
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[c]);
  }

  init();
})();
