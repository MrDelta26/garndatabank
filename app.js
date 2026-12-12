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
  let currentEmployee = null;
  let employeeProfiles = [];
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
    if (session) {
      const { data: account } = await supabase.from("employee_accounts")
        .select("user_id, username, employee_id, status, role")
        .eq("user_id", session.user.id).maybeSingle();
      if (account && String(account.status).toLowerCase() === "active") currentEmployee = account;
      await enterArchive(session.user);
    } else { showScreen("login-screen"); status("OFFLINE"); }
  }

  $("login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.submitter;
    button.disabled = true;
    $("login-message").textContent = "AUTHENTICATING...";
    const username = $("login-email").value.trim().toLowerCase();
    const password = $("login-password").value;
    const isSharedReader = username === "databank_user";
    const email = isSharedReader ? "databank_user@archive.local" : `${username}@employees.garn.local`;
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    button.disabled = false;
    if (error) { $("login-message").textContent = "ACCESS DENIED: " + errorText(error); return; }
    if (!isSharedReader) {
      const { data: account, error: accountError } = await supabase.from("employee_accounts")
        .select("user_id, username, employee_id, status, role")
        .eq("user_id", data.user.id).maybeSingle();
  if (accountError || !account || String(account.status).toLowerCase() !== "active") {
  await supabase.auth.signOut();

  let message = "ACCESS DENIED: NO EMPLOYEE RECORD FOUND.";

  if (accountError) {
    message = "EMPLOYEE RECORD VERIFICATION FAILED: " + errorText(accountError);
  } else if (account.status === "suspended") {
    message = "ACCESS DENIED: EMPLOYEE ACCOUNT SUSPENDED.";
  } else if (account.status === "terminated") {
    message = "ACCESS DENIED: EMPLOYMENT TERMINATED.";
  } else if (account.status === "pending") {
    message = "ACCESS DENIED: ACCOUNT AWAITING APPROVAL.";
  }

  $("login-message").textContent = message;
  return;
}
      currentEmployee = account;
    } else {
      currentEmployee = null;
    }
    $("login-message").textContent = "";
    await enterArchive(data.user);
  });

  $("logout-button").addEventListener("click", async () => {
    await supabase.auth.signOut();
    folderGrants.clear(); documentGrants.clear();
    activeFolder = null;
    currentEmployee = null;
    $("employee-nav").classList.add("hidden");
    $("personnel-area").classList.add("hidden");
    $("folder-list").classList.remove("hidden");
    status("OFFLINE");
    $("document-area").classList.add("hidden");
    showScreen("login-screen");
  });

  async function enterArchive(user) {
    status(currentEmployee ? `EMPLOYEE // ${currentEmployee.employee_id || currentEmployee.username}` : "READER SESSION");
    showScreen("archive-screen");
    $("employee-nav").classList.toggle("hidden", !currentEmployee);
    $("personnel-area").classList.add("hidden");
    $("folder-list").classList.remove("hidden");
    $("document-area").classList.add("hidden");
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

  $("show-archive-button").addEventListener("click", () => {
    $("personnel-area").classList.add("hidden");
    $("folder-list").classList.remove("hidden");
    $("document-area").classList.add("hidden");
  });

  $("show-personnel-button").addEventListener("click", loadPersonnelDirectory);

  async function loadPersonnelDirectory() {
    if (!currentEmployee) return;
    $("folder-list").classList.add("hidden");
    $("document-area").classList.add("hidden");
    $("personnel-area").classList.remove("hidden");
    $("profile-detail").classList.add("hidden");
    $("personnel-list").innerHTML = '<p class="muted">RETRIEVING PERSONNEL RECORDS...</p>';
    const { data, error } = await supabase.from("employee_profiles")
      .select("user_id, employee_name, pronouns, bio, achievements, missions, updated_at")
      .order("employee_name");
    if (error) {
      $("personnel-list").textContent = "PERSONNEL DATABASE ERROR: " + errorText(error);
      return;
    }
    employeeProfiles = data || [];
    const ids = employeeProfiles.map(profile => profile.user_id).filter(Boolean);
    if (ids.length) {
      const { data: accounts } = await supabase.from("employee_accounts")
        .select("user_id, username, employee_id").in("user_id", ids);
      const accountMap = new Map((accounts || []).map(account => [account.user_id, account]));
      employeeProfiles = employeeProfiles.map(profile => ({ ...profile, account: accountMap.get(profile.user_id) || null }));
    }
    renderPersonnelDirectory();
  }

  function renderPersonnelDirectory() {
    const list = $("personnel-list");
    list.innerHTML = "";
    employeeProfiles.forEach(profile => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "personnel-card";
      const username = profile.account?.username ? "@" + profile.account.username : "EMPLOYEE RECORD";
      card.innerHTML = `<span><strong>${escapeHtml(profile.employee_name || "UNNAMED EMPLOYEE")}</strong><small>${escapeHtml(username)} // ${escapeHtml(profile.pronouns || "PRONOUNS NOT LISTED")}</small></span><span class="state open">VIEW RECORD</span>`;
      card.addEventListener("click", () => showEmployeeProfile(profile));
      list.appendChild(card);
    });
    if (!employeeProfiles.length) list.innerHTML = '<p class="muted">NO PERSONNEL RECORDS AVAILABLE.</p>';
  }

  function showEmployeeProfile(profile) {
    const detail = $("profile-detail");
    detail.classList.remove("hidden");
    const account = profile.account || (profile.user_id === currentEmployee.user_id ? currentEmployee : null);
    detail.innerHTML = `
      <div class="profile-topline"><span class="eyebrow">G.A.R.N. PERSONNEL RECORD</span><span class="state open">ACTIVE RECORD</span></div>
      <h2>${escapeHtml(profile.employee_name || "UNNAMED EMPLOYEE")}</h2>
      <p class="profile-subtitle">${account ? "@" + escapeHtml(account.username) + " // " + escapeHtml(account.employee_id || "ID UNASSIGNED") : "EMPLOYEE RECORD // VERIFIED"}</p>
      <div class="profile-section"><div class="eyebrow">PRONOUNS</div><p>${escapeHtml(profile.pronouns || "NOT PROVIDED")}</p></div>
      <div class="profile-section"><div class="eyebrow">BIOGRAPHY</div><p>${escapeHtml(profile.bio || "NO BIOGRAPHY ON FILE.")}</p></div>
      <div class="profile-section"><div class="eyebrow">NOTABLE ACHIEVEMENTS</div><div id="profile-achievements"></div></div>
      <div class="profile-section"><div class="eyebrow">MISSION HISTORY</div><div id="profile-missions"></div></div>
      <p class="tiny">LAST UPDATED: ${profile.updated_at ? escapeHtml(new Date(profile.updated_at).toLocaleString()) : "NOT RECORDED"}</p>`;
    renderJsonEntries($("profile-achievements"), profile.achievements, "NO ACHIEVEMENTS RECORDED.");
    renderJsonEntries($("profile-missions"), profile.missions, "NO MISSIONS RECORDED.");
    detail.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderJsonEntries(container, value, emptyMessage) {
    container.innerHTML = "";
    let entries = value;
    if (typeof entries === "string") {
      try { entries = JSON.parse(entries); } catch { entries = [entries]; }
    }
    if (!Array.isArray(entries)) entries = entries && typeof entries === "object" ? Object.entries(entries).map(([title, description]) => ({ title, description })) : [];
    if (!entries.length) { container.textContent = emptyMessage; return; }
    entries.forEach(entry => {
      const item = document.createElement("div");
      item.className = "profile-entry";
      if (typeof entry === "string") item.textContent = entry;
      else {
        const title = entry.title || entry.name || entry.mission || entry.code || "ENTRY";
        const description = entry.description || entry.details || entry.result || entry.status || "";
        const heading = document.createElement("strong");
        heading.textContent = title;
        item.appendChild(heading);
        if (description) {
          const body = document.createElement("p");
          body.textContent = description;
          item.appendChild(body);
        }
      }
      container.appendChild(item);
    });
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
