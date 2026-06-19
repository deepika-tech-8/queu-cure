const REG_PREFIX = "QC26-1489";

const diseaseRoutes = {
  "Fever": { department: "General Medicine", doctor: "Dr. Meera Sharma", room: "Room 101" },
  "Cough or breathing problem": { department: "Pulmonology", doctor: "Dr. Arjun Menon", room: "Room 204" },
  "Chest pain": { department: "Cardiology", doctor: "Dr. K. Rao", room: "Emergency Bay" },
  "Skin allergy": { department: "Dermatology", doctor: "Dr. Nisha Patel", room: "Room 112" },
  "Bone or joint pain": { department: "Orthopedics", doctor: "Dr. Iqbal Khan", room: "Room 118" },
  "Eye problem": { department: "Ophthalmology", doctor: "Dr. S. Iyer", room: "Room 210" },
  "Stomach pain": { department: "Gastroenterology", doctor: "Dr. Tara Das", room: "Room 107" },
  "Pregnancy care": { department: "Gynecology", doctor: "Dr. Ananya Sen", room: "Room 122" },
  "Child care": { department: "Pediatrics", doctor: "Dr. Vivek Jain", room: "Room 103" },
  "General checkup": { department: "General Medicine", doctor: "Dr. Meera Sharma", room: "Room 101" },
};

const highRiskDiseases = new Set(["Chest pain", "Cough or breathing problem", "Pregnancy care", "Child care"]);
const riskKeywords = ["severe", "bleeding", "faint", "unconscious", "breath", "pain", "elderly", "baby", "pregnant"];

let state = {
  queue: [],
  currentToken: null,
  nextToken: 1,
  avgTime: 5,
  myToken: null,
  timerEndsAt: null,
};

let timerInterval = null;
let channel = null;

try {
  channel = new BroadcastChannel("queue-cure-26");
  channel.onmessage = (event) => {
    if (event.data.type === "STATE_UPDATE") {
      state = event.data.state;
      renderAll();
      tickTimer();
    }
    if (event.data.type === "REQUEST_STATE") broadcast();
  };
  channel.postMessage({ type: "REQUEST_STATE" });
} catch (error) {
  console.info("BroadcastChannel unavailable; app will run in single-tab mode.");
}

function broadcast() {
  if (!channel) return;
  channel.postMessage({ type: "STATE_UPDATE", state: JSON.parse(JSON.stringify(state)) });
}

function setupDepartments() {
  const departments = [...new Set(Object.values(diseaseRoutes).map((route) => route.department))];
  const select = document.getElementById("patient-department");
  if (!select) return;
  select.innerHTML = departments.map((department) => `<option value="${department}">${department}</option>`).join("");
  syncDepartmentFromDisease();
}

function syncDepartmentFromDisease() {
  const disease = document.getElementById("patient-disease").value;
  document.getElementById("patient-department").value = getRoute(disease).department;
}

function getRoute(disease, departmentOverride) {
  const base = diseaseRoutes[disease] || diseaseRoutes["General checkup"];
  if (!departmentOverride || departmentOverride === base.department) return base;
  return {
    department: departmentOverride,
    doctor: `${departmentOverride} Doctor`,
    room: "Front desk will guide",
  };
}

function createRegistration(token) {
  return `${REG_PREFIX}-${String(token).padStart(3, "0")}`;
}

function calculateRisk(disease, notes, emergency) {
  const noteText = String(notes || "").toLowerCase();
  let score = emergency ? 80 : 20;
  if (highRiskDiseases.has(disease)) score += 25;
  riskKeywords.forEach((keyword) => {
    if (noteText.includes(keyword)) score += 8;
  });

  score = Math.min(100, score);
  if (score >= 75) return { score, level: "critical", reason: emergency ? "Emergency priority selected" : "High-risk symptoms detected" };
  if (score >= 45) return { score, level: "watch", reason: "Needs receptionist attention" };
  return { score, level: "routine", reason: "Routine queue flow" };
}

function buildPatientMessage(token, name, route, avgTime) {
  return `Hi ${name}, your token ${formatToken(token)} is routed to ${route.doctor}, ${route.room}. Estimated wait updates live; current slot length is ${avgTime} min.`;
}

function addPatient(nameOverride, phoneOverride, diseaseOverride, emergencyOverride, notesOverride) {
  const name = (nameOverride ?? document.getElementById("patient-name").value.trim()) || "Anonymous Patient";
  const phone = (phoneOverride ?? document.getElementById("patient-phone").value.trim()) || "";
  const disease = diseaseOverride ?? document.getElementById("patient-disease").value;
  const department = diseaseOverride ? null : document.getElementById("patient-department")?.value;
  const notes = notesOverride ?? document.getElementById("patient-notes")?.value.trim() ?? "";
  const emergency = emergencyOverride ?? document.getElementById("emergency-patient").checked;
  const token = state.nextToken++;
  const route = getRoute(disease, department);
  const risk = calculateRisk(disease, notes, emergency);

  const patient = {
    id: Date.now() + Math.random(),
    registrationId: createRegistration(token),
    name,
    phone,
    disease,
    notes,
    token,
    status: "waiting",
    emergency,
    department: route.department,
    doctor: route.doctor,
    room: route.room,
    riskScore: risk.score,
    riskLevel: risk.level,
    riskReason: risk.reason,
    notification: buildPatientMessage(token, name, route, state.avgTime),
    registeredAt: Date.now(),
  };

  if (emergency || risk.level === "critical") {
    const firstWaitingIndex = state.queue.findIndex((item) => item.status === "waiting");
    if (firstWaitingIndex >= 0) state.queue.splice(firstWaitingIndex, 0, patient);
    else state.queue.push(patient);
  } else {
    state.queue.push(patient);
  }

  if (!nameOverride) {
    document.getElementById("patient-name").value = "";
    document.getElementById("patient-phone").value = "";
    document.getElementById("patient-notes").value = "";
    document.getElementById("emergency-patient").checked = false;
  }

  addNotification(`${patient.registrationId} registered for ${patient.department}`);
  if (risk.level === "critical") addNotification(`Critical triage alert: ${patient.name} needs fast review`);
  renderAll();
  broadcast();
  toast(`${patient.registrationId} sent to ${patient.doctor}`);
  return patient;
}

function callNext() {
  const waiting = state.queue.filter((patient) => patient.status === "waiting");
  if (!waiting.length) {
    toast("No patients waiting.", "warn");
    return;
  }

  state.queue.forEach((patient) => {
    if (patient.status === "serving") patient.status = "done";
  });

  const next = waiting[0];
  next.status = "serving";
  state.currentToken = next.token;
  startTimer();
  announceToken(next);
  addNotification(`Token ${formatToken(next.token)} called to ${next.room}`);
  renderAll();
  broadcast();
  toast(`${next.name} called to ${next.doctor}`);
}

function announceToken(patient) {
  const message = `Token ${String(patient.token).padStart(3, "0")}, please proceed to ${patient.room}`;
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(message));
  }
  addNotification(`Voice announcement: ${message}`);
}

function completeCurrent() {
  const serving = state.queue.find((patient) => patient.status === "serving");
  if (!serving) {
    toast("No patient is being served.", "warn");
    return;
  }

  serving.status = "done";
  state.currentToken = null;
  state.timerEndsAt = null;
  stopTimer();
  addNotification(`${formatToken(serving.token)} consultation completed`);
  renderAll();
  broadcast();
}

function markNoShow(patientId) {
  const patient = state.queue.find((item) => item.id === patientId);
  if (!patient) return;
  patient.status = "no-show";
  addNotification(`${formatToken(patient.token)} marked as no-show`);
  renderAll();
  broadcast();
  toast(`${patient.name} marked no-show`);
}

function recallPatient(patientId) {
  const patient = state.queue.find((item) => item.id === patientId);
  if (!patient) return;
  addNotification(`Recall sent: ${patient.notification}`);
  toast("Recall message ready for patient display.");
}

function saveAvgTime() {
  const val = parseInt(document.getElementById("avg-time").value, 10) || 5;
  state.avgTime = Math.max(1, Math.min(60, val));
  renderAll();
  broadcast();
}

function clearQueue() {
  if (!confirm("Clear entire queue?")) return;
  state.queue = [];
  state.currentToken = null;
  state.nextToken = 1;
  state.myToken = null;
  state.timerEndsAt = null;
  stopTimer();
  renderAll();
  broadcast();
  toast("Queue cleared.");
}

function seedDemoQueue() {
  const demoPatients = [
    ["Arun Kumar", "Chest pain", true, "Severe chest pain and sweating"],
    ["Latha S", "Fever", false, "High fever for 3 days"],
    ["Baby Nila", "Child care", false, "Baby cough and breathing trouble"],
    ["Ramesh P", "Bone or joint pain", false, "Knee pain after fall"],
    ["Farah B", "Skin allergy", false, "Itching and rash"],
  ];

  demoPatients.forEach(([name, disease, emergency, notes]) => {
    addPatient(name, "", disease, emergency, notes);
  });
  toast("Demo rush added for presentation.");
}

function exportDailyReport() {
  const rows = [
    ["Registration ID", "Token", "Name", "Disease", "Department", "Doctor", "Room", "Status", "Risk", "Registered At"],
    ...state.queue.map((patient) => [
      patient.registrationId,
      formatToken(patient.token),
      patient.name,
      patient.disease,
      patient.department,
      patient.doctor,
      patient.room,
      patient.status,
      `${patient.riskLevel || "routine"} ${patient.riskScore || 20}/100`,
      new Date(patient.registeredAt).toLocaleString("en-IN"),
    ]),
  ];
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `queue-cure-report-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  toast("Daily report exported.");
}

function lookupToken() {
  const input = document.getElementById("lookup-token");
  const result = document.getElementById("lookup-result");
  const token = parseInt(input?.value, 10);
  const patient = state.queue.find((item) => item.token === token);

  if (!patient) {
    result.innerHTML = "Token not found. Please check the number on your slip.";
    return;
  }

  state.myToken = patient.token;
  renderAll();
  const waiting = state.queue.filter((item) => item.status === "waiting");
  const serving = state.queue.find((item) => item.status === "serving");
  const ahead = waiting.findIndex((item) => item.token === patient.token);
  const waitText = patient.status === "serving"
    ? "Now serving"
    : patient.status === "done"
      ? "Completed"
      : patient.status === "no-show"
        ? "Marked no-show"
        : `About ${(Math.max(0, ahead) + (serving ? 1 : 0)) * state.avgTime} min`;

  result.innerHTML = `<strong>${formatToken(patient.token)} - ${escHtml(patient.name)}</strong><br>${escHtml(patient.doctor)}, ${escHtml(patient.room)}<br>Status: ${escHtml(patient.status)}. Wait: ${escHtml(waitText)}.`;
  broadcast();
}

function patientSelfRegister() {
  const nameInput = document.getElementById("pt-name-input");
  const diseaseInput = document.getElementById("pt-disease-input");
  const name = nameInput.value.trim();

  if (!name) {
    toast("Enter your name first.", "warn");
    return;
  }

  const patient = addPatient(name, "", diseaseInput.value, false, "Self registered from patient kiosk");
  state.myToken = patient.token;
  nameInput.value = "";
  renderAll();
  broadcast();
}

function startTimer() {
  stopTimer();
  state.timerEndsAt = Date.now() + state.avgTime * 60 * 1000;
  timerInterval = setInterval(tickTimer, 500);
  tickTimer();
}

function stopTimer() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = null;
}

function tickTimer() {
  const recEl = document.getElementById("rec-timer");
  const ptEl = document.getElementById("pt-timer");
  const recBar = document.getElementById("rec-timer-bar");
  if (!recEl) return;

  if (!state.timerEndsAt) {
    setTimerDisplay("--:--", 0);
    return;
  }

  const total = state.avgTime * 60 * 1000;
  const remaining = Math.max(0, Math.round((state.timerEndsAt - Date.now()) / 1000));
  const pct = Math.min(100, Math.round(((total - remaining * 1000) / total) * 100));
  const mins = Math.floor(remaining / 60);
  const secs = remaining % 60;
  const label = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

  setTimerDisplay(label, pct, remaining <= 60, remaining === 0);
  if (ptEl) ptEl.textContent = label;
  if (recBar) recBar.style.width = `${pct}%`;

  if (remaining === 0) {
    stopTimer();
    toast("Consultation time finished.", "warn");
  }
}

function setTimerDisplay(label, pct, isLow = false, isDone = false) {
  ["rec-timer", "pt-timer"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = label;
    el.classList.toggle("timer-low", isLow && !isDone);
    el.classList.toggle("timer-done", isDone);
  });

  const recBar = document.getElementById("rec-timer-bar");
  if (recBar) {
    recBar.style.width = `${pct}%`;
    recBar.style.background = isDone ? "var(--danger)" : isLow ? "var(--warning)" : "var(--primary)";
  }
}

function renderAll() {
  renderReceptionistView();
  renderPatientView();
  updateTrafficStatus();
}

function renderReceptionistView() {
  const waiting = state.queue.filter((patient) => patient.status === "waiting");
  const done = state.queue.filter((patient) => patient.status === "done");
  const departments = new Set(state.queue.map((patient) => patient.department));
  const critical = waiting.filter((patient) => patient.riskLevel === "critical");
  const avgWait = waiting.length ? Math.round(waiting.reduce((sum, patient) => sum + getWaitedMinutes(patient), 0) / waiting.length) : 0;

  setText("stat-total", state.queue.length);
  setText("stat-waiting", waiting.length);
  setText("stat-served", done.length);
  setText("stat-dept", departments.size);
  setText("stat-risk", critical.length);
  setText("stat-avg-wait", `${avgWait}m`);

  const serving = state.queue.find((patient) => patient.status === "serving");
  setFlashText("rec-current-token", serving ? formatToken(serving.token) : "---");
  setText("rec-current-meta", serving ? `${serving.doctor} - ${serving.room}` : "Doctor room waiting");

  const nextBtn = document.getElementById("call-next-btn");
  if (nextBtn) nextBtn.disabled = waiting.length === 0;

  const listEl = document.getElementById("queue-list");
  const visible = state.queue.filter((patient) => !["done", "no-show"].includes(patient.status));
  renderQueueIntelligence(waiting, serving);

  if (!visible.length) {
    listEl.innerHTML = '<li class="empty-state">No patients in queue yet. Register the first patient above.</li>';
    return;
  }

  listEl.innerHTML = "";
  visible.forEach((patient) => {
    const item = document.createElement("li");
    const isServing = patient.status === "serving";
    const waitingPosition = waiting.findIndex((item) => item.id === patient.id);
    const waitMins = waitingPosition >= 0 ? (waitingPosition + (serving ? 1 : 0)) * state.avgTime : 0;
    const riskLabel = patient.riskLevel === "critical" ? "Critical" : patient.riskLevel === "watch" ? "Watch" : "Routine";

    item.className = `queue-item${isServing ? " serving" : ""}${patient.emergency ? " emergency" : ""}`;
    item.innerHTML = `
      <span class="q-token">${formatToken(patient.token)}</span>
      <div class="q-body">
        <div class="q-name">${escHtml(patient.name)}</div>
        <div class="q-meta">
          <span>${escHtml(patient.registrationId)}</span>
          <span>${escHtml(patient.disease)}</span>
          <span>${escHtml(patient.department)}</span>
          <span>${escHtml(patient.doctor)}</span>
          <span>${escHtml(patient.room)}</span>
          <span>Risk ${patient.riskScore || 20}/100</span>
          ${patient.status === "waiting" ? `<span>~${waitMins} min</span>` : ""}
        </div>
      </div>
      <span class="q-badge ${isServing ? "badge-serving" : patient.riskLevel === "critical" || patient.emergency ? "badge-emergency" : ""}">
        ${isServing ? "Serving" : riskLabel}
      </span>
      <div class="q-actions">
        <button class="mini-action" title="Send recall message" onclick="recallPatient(${patient.id})">Ping</button>
        ${patient.status === "waiting" ? `<button class="mini-action warn" title="Mark no-show" onclick="markNoShow(${patient.id})">No-show</button>` : ""}
        <button class="btn-print-slip" title="Print token slip" onclick="openSlipModal(${patient.id})">Slip</button>
      </div>
    `;
    listEl.appendChild(item);
  });
}

function renderQueueIntelligence(waiting, serving) {
  const critical = waiting.filter((patient) => patient.riskLevel === "critical");
  const longest = waiting.reduce((top, patient) => !top || getWaitedMinutes(patient) > getWaitedMinutes(top) ? patient : top, null);
  const deptLoad = waiting.reduce((load, patient) => {
    load[patient.department] = (load[patient.department] || 0) + 1;
    return load;
  }, {});
  const maxLoad = Math.max(1, ...Object.values(deptLoad));

  if (critical.length) {
    setText("insight-action", "Fast-track critical token");
    setText("insight-detail", `${formatToken(critical[0].token)} has ${critical[0].riskReason.toLowerCase()}.`);
  } else if (waiting.length && !serving) {
    setText("insight-action", "Call next patient");
    setText("insight-detail", `${formatToken(waiting[0].token)} is ready for the doctor.`);
  } else if (waiting.length) {
    setText("insight-action", "Monitor waiting room");
    setText("insight-detail", `${waiting.length} patient${waiting.length === 1 ? "" : "s"} waiting after current consultation.`);
  } else {
    setText("insight-action", "Register a patient");
    setText("insight-detail", "The desk is ready.");
  }

  setText("insight-longest", longest ? `${getWaitedMinutes(longest)} min` : "0 min");
  setText("insight-longest-detail", longest ? `${longest.name} - ${formatToken(longest.token)}` : "No patient waiting.");

  const deptEl = document.getElementById("dept-load");
  if (deptEl) {
    const rows = Object.entries(deptLoad).sort((a, b) => b[1] - a[1]);
    deptEl.innerHTML = rows.length ? rows.map(([department, count]) => `
      <div class="dept-row">
        <span class="dept-name">${escHtml(department)}</span>
        <span class="load-track"><span class="load-fill" style="width:${Math.round((count / maxLoad) * 100)}%"></span></span>
        <span>${count} waiting</span>
      </div>
    `).join("") : '<div class="risk-empty">No department load yet.</div>';
  }

  const riskEl = document.getElementById("risk-list");
  if (riskEl) {
    riskEl.innerHTML = critical.length ? critical.map((patient) => `
      <div class="risk-item">${formatToken(patient.token)} ${escHtml(patient.name)} - ${escHtml(patient.riskReason)}. Route: ${escHtml(patient.room)}</div>
    `).join("") : '<div class="risk-empty">No critical triage alerts right now.</div>';
  }
}

function renderPatientView() {
  const serving = state.queue.find((patient) => patient.status === "serving");
  const waiting = state.queue.filter((patient) => patient.status === "waiting");
  const myPatient = state.myToken ? state.queue.find((patient) => patient.token === state.myToken) : null;

  setFlashText("pt-current-token", serving ? formatToken(serving.token) : "---");
  setText("pt-current-name", serving ? serving.name : "Waiting for doctor...");
  setText("pt-current-room", serving ? `${serving.doctor} - ${serving.room}` : "Please watch the screen for your token.");

  if (myPatient) {
    setText("pt-your-token", formatToken(myPatient.token));
    if (myPatient.status === "serving") {
      setText("pt-ahead", "0");
      setText("pt-est-wait", "Now");
      setProgress(100);
    } else if (myPatient.status === "done") {
      setText("pt-ahead", "Done");
      setText("pt-est-wait", "Complete");
      setProgress(100);
    } else {
      const ahead = waiting.findIndex((patient) => patient.token === state.myToken);
      setText("pt-ahead", Math.max(0, ahead));
      setText("pt-est-wait", ahead > 0 || serving ? `~${(ahead + (serving ? 1 : 0)) * state.avgTime} min` : "<1 min");
      const totalBefore = state.queue.filter((patient) => patient.token <= myPatient.token).length;
      const completedBefore = state.queue.filter((patient) => patient.status === "done" && patient.token < myPatient.token).length;
      setProgress(totalBefore > 1 ? Math.round((completedBefore / (totalBefore - 1)) * 100) : 0);
    }
  } else {
    setText("pt-your-token", "---");
    setText("pt-ahead", waiting.length);
    setText("pt-est-wait", waiting.length ? `~${waiting.length * state.avgTime} min` : "--");
    setProgress(0);
  }
}

function updateTrafficStatus() {
  const waiting = state.queue.filter((patient) => patient.status === "waiting").length;
  const el = document.getElementById("traffic-status");
  if (!el) return;

  if (waiting === 0) {
    el.textContent = "Clear";
    el.style.color = "#8be0df";
  } else if (waiting <= 3) {
    el.textContent = "Low";
    el.style.color = "#ffe066";
  } else if (waiting <= 7) {
    el.textContent = "Busy";
    el.style.color = "#ffa94d";
  } else {
    el.textContent = "Full";
    el.style.color = "#ff8787";
  }
}

function openSlipModal(patientId) {
  const patient = state.queue.find((item) => item.id === patientId);
  if (!patient) return;

  const now = new Date();
  const dateStr = now.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const timeStr = now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  const html = buildSlipHTML(patient, dateStr, timeStr);
  document.getElementById("slip-preview").innerHTML = html;
  document.getElementById("slip-printable").innerHTML = html;
  document.getElementById("slip-modal").classList.add("open");
}

function buildSlipHTML(patient, dateStr, timeStr) {
  return `
    <div class="slip">
      <div class="slip-clinic-name">Queue Cure Hospital</div>
      <div class="slip-clinic-sub">Competition Registration ${REG_PREFIX}</div>
      <div class="slip-divider"></div>
      <div class="slip-token-big">${formatToken(patient.token)}</div>
      <div class="slip-row"><span class="slip-key">Unique ID</span><span class="slip-val">${escHtml(patient.registrationId)}</span></div>
      <div class="slip-row"><span class="slip-key">Patient</span><span class="slip-val">${escHtml(patient.name)}</span></div>
      <div class="slip-row"><span class="slip-key">Disease</span><span class="slip-val">${escHtml(patient.disease)}</span></div>
      <div class="slip-row"><span class="slip-key">Department</span><span class="slip-val">${escHtml(patient.department)}</span></div>
      <div class="slip-row"><span class="slip-key">Doctor</span><span class="slip-val">${escHtml(patient.doctor)}</span></div>
      <div class="slip-row"><span class="slip-key">Room</span><span class="slip-val">${escHtml(patient.room)}</span></div>
      <div class="slip-row"><span class="slip-key">Triage</span><span class="slip-val">${escHtml(patient.riskLevel || "routine")} (${patient.riskScore || 20}/100)</span></div>
      <div class="slip-row"><span class="slip-key">Date</span><span class="slip-val">${dateStr}</span></div>
      <div class="slip-row"><span class="slip-key">Time</span><span class="slip-val">${timeStr}</span></div>
      <div class="slip-divider"></div>
      <div class="slip-footer">${escHtml(patient.notification || "Live updates available on the waiting room display.")}</div>
      <div class="slip-footer">Please keep this slip and wait for your token on the display.</div>
    </div>
  `;
}

function closeSlipModal(event) {
  if (event && event.target !== document.getElementById("slip-modal")) return;
  document.getElementById("slip-modal").classList.remove("open");
}

function printSlip() {
  const printContent = document.getElementById("slip-printable").innerHTML;
  const win = window.open("", "_blank", "width=420,height=620");
  win.document.write(`<!DOCTYPE html><html><head><title>Token Slip</title><style>
    *{box-sizing:border-box}body{font-family:Arial,sans-serif;padding:22px;display:grid;place-items:center}
    .slip{width:300px;padding:22px;border:2px dashed #111;text-align:center}.slip-clinic-name{font-weight:800;font-size:18px}
    .slip-clinic-sub,.slip-footer{color:#555;font-size:11px;margin-top:4px}.slip-token-big{font-size:54px;font-weight:800;color:#087f8c;margin:12px 0}
    .slip-row{display:flex;justify-content:space-between;gap:10px;font-size:12px;margin-top:7px;text-align:left}.slip-val{font-weight:800;text-align:right}
    .slip-divider{border-top:1px dashed #999;margin:13px 0}
  </style></head><body>${printContent}</body></html>`);
  win.document.close();
  win.onload = () => {
    win.focus();
    win.print();
  };
}

function switchView(viewId, event) {
  document.querySelectorAll(".view").forEach((view) => view.classList.remove("active"));
  document.querySelectorAll(".tab-btn").forEach((button) => button.classList.remove("active"));
  document.getElementById(`view-${viewId}`).classList.add("active");
  event.currentTarget.classList.add("active");
  renderAll();
}

function addNotification(message) {
  const list = document.getElementById("notification-list");
  const badge = document.getElementById("notif-badge");
  if (!list) return;

  if (list.querySelector(".notif-empty")) list.innerHTML = "";

  const now = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  const item = document.createElement("div");
  item.className = "notif-item";
  item.innerHTML = `<span>${escHtml(message)}</span><span class="notif-time">${now}</span>`;
  list.prepend(item);

  while (list.children.length > 10) list.removeChild(list.lastChild);

  if (badge) {
    const count = parseInt(badge.dataset.count || "0", 10) + 1;
    badge.dataset.count = count;
    badge.textContent = count;
    badge.style.display = "grid";
  }
}

function clearNotifications() {
  document.getElementById("notification-list").innerHTML = '<div class="notif-empty">No activity yet.</div>';
  const badge = document.getElementById("notif-badge");
  if (badge) {
    badge.dataset.count = "0";
    badge.style.display = "none";
  }
}

function toggleNotifPanel() {
  document.getElementById("notif-panel").classList.toggle("open");
  const badge = document.getElementById("notif-badge");
  if (badge) {
    badge.dataset.count = "0";
    badge.style.display = "none";
  }
}

function toast(message, type = "info") {
  const wrap = document.getElementById("toast-wrap");
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  if (type === "warn") el.style.background = "var(--warning)";
  wrap.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function setFlashText(id, value) {
  const el = document.getElementById(id);
  if (!el || el.textContent === value) return;
  el.textContent = value;
  el.classList.remove("flash");
  void el.offsetWidth;
  el.classList.add("flash");
}

function setProgress(value) {
  const el = document.getElementById("pt-progress-bar");
  if (el) el.style.width = `${value}%`;
}

function getWaitedMinutes(patient) {
  if (!patient?.registeredAt) return 0;
  return Math.max(0, Math.floor((Date.now() - patient.registeredAt) / 60000));
}

function csvCell(value) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function formatToken(token) {
  return `#${String(token).padStart(3, "0")}`;
}

function escHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

setupDepartments();
renderAll();
tickTimer();
