/* ═══════════════════════════════════════════════
   VIRTUAL NURSE — symptom triage + FAQ chatbot
   Reads diseaseRoutes / getRoute / escHtml from app.js (loaded first)
═══════════════════════════════════════════════ */

const nurseSymptomMap = [
  { keys: ["fever", "temperature", "hot body", "chills"], disease: "Fever" },
  { keys: ["cough", "breath", "breathing", "asthma", "wheeze"], disease: "Cough or breathing problem" },
  { keys: ["chest pain", "chest", "heart"], disease: "Chest pain" },
  { keys: ["rash", "allergy", "itch", "skin"], disease: "Skin allergy" },
  { keys: ["bone", "joint", "knee", "fracture", "sprain", "back pain"], disease: "Bone or joint pain" },
  { keys: ["eye", "vision", "blurry"], disease: "Eye problem" },
  { keys: ["stomach", "abdomen", "vomit", "nausea", "diarrhea"], disease: "Stomach pain" },
  { keys: ["pregnant", "pregnancy", "prenatal"], disease: "Pregnancy care" },
  { keys: ["baby", "child", "infant", "kid"], disease: "Child care" },
  { keys: ["checkup", "general", "routine"], disease: "General checkup" },
];

const nurseEmergencyWords = ["severe", "bleeding", "unconscious", "faint", "can't breathe", "cannot breathe", "chest pain"];

const nurseFaqs = [
  { keys: ["visiting hour", "timing", "open", "close"], reply: "The clinic desk is open 8:00 AM – 8:00 PM, every day including weekends." },
  { keys: ["bring", "carry", "documents", "id"], reply: "Please bring a valid photo ID and any previous prescriptions or reports if you have them." },
  { keys: ["wait", "how long", "queue time"], reply: "Wait time depends on live queue load — check the 'Estimated wait' card on the Patient Kiosk screen, it updates in real time." },
  { keys: ["token", "number"], reply: "Your token number is generated the moment you register. You can track it anytime using the Token Tracker on the Patient Kiosk screen." },
  { keys: ["doctor", "which doctor"], reply: "Your doctor is assigned automatically based on your symptom/department, and shown right after you register." },
  { keys: ["emergency", "urgent"], reply: "If this is a medical emergency, please tell the reception desk immediately or mark 'Emergency priority' while registering — you'll be moved to the front of the queue." },
  { keys: ["payment", "fee", "cost", "price"], reply: "Consultation fees are collected at the reception desk after your token is called. UPI and cash are both accepted." },
  { keys: ["location", "address", "where"], reply: "This is the Queue Cure 26 clinic — registration series QC26-1489. Please ask the front desk for the building map if you're unsure of the room." },
];

const nurseQuickStarters = [
  "I have a fever",
  "Chest pain",
  "Visiting hours?",
  "What do I bring?",
  "Track my token",
];

let nurseState = {
  opened: false,
  awaitingConfirm: null, // { disease }
};

function toggleNurseChat() {
  const chat = document.getElementById("nurse-chat");
  const badge = document.getElementById("nurse-fab-badge");
  nurseState.opened = !nurseState.opened;
  chat.classList.toggle("open", nurseState.opened);

  if (nurseState.opened) {
    badge.style.display = "none";
    if (!chat.dataset.greeted) {
      chat.dataset.greeted = "1";
      nurseGreet();
    }
    document.getElementById("nurse-input").focus();
  }
}

function nurseGreet() {
  nurseAddBotMessage(
    "Hi, I'm your Virtual Nurse. Tell me your symptoms and I'll suggest the right department, or ask me a question about visiting hours, tokens, or what to bring."
  );
  nurseShowQuickReplies(nurseQuickStarters);
}

function nurseAddMessage(text, sender) {
  const body = document.getElementById("nurse-chat-body");
  const el = document.createElement("div");
  el.className = `nurse-msg ${sender}`;
  el.innerHTML = text;
  body.appendChild(el);
  body.scrollTop = body.scrollHeight;
  return el;
}

function nurseAddBotMessage(text) {
  return nurseAddMessage(text, "bot");
}

function nurseAddUserMessage(text) {
  return nurseAddMessage(escHtml(text), "user");
}

function nurseShowTyping() {
  const body = document.getElementById("nurse-chat-body");
  const el = document.createElement("div");
  el.className = "nurse-typing";
  el.id = "nurse-typing-indicator";
  el.innerHTML = "<span></span><span></span><span></span>";
  body.appendChild(el);
  body.scrollTop = body.scrollHeight;
  return el;
}

function nurseRemoveTyping() {
  const el = document.getElementById("nurse-typing-indicator");
  if (el) el.remove();
}

function nurseShowQuickReplies(options) {
  const wrap = document.getElementById("nurse-quick-replies");
  wrap.innerHTML = "";
  options.forEach((label) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "nurse-chip";
    btn.textContent = label;
    btn.onclick = () => nurseHandleInput(label);
    wrap.appendChild(btn);
  });
}

function nurseClearQuickReplies() {
  document.getElementById("nurse-quick-replies").innerHTML = "";
}

function handleNurseSubmit(event) {
  event.preventDefault();
  const input = document.getElementById("nurse-input");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  nurseHandleInput(text);
}

function nurseHandleInput(rawText) {
  nurseAddUserMessage(rawText);
  nurseClearQuickReplies();

  nurseShowTyping();
  const delay = 420 + Math.random() * 380;

  setTimeout(() => {
    nurseRemoveTyping();
    nurseRespond(rawText);
  }, delay);
}

function nurseRespond(rawText) {
  const text = rawText.toLowerCase();

  // 1) Handle pending confirmation (yes/no to "should I fill the form?")
  if (nurseState.awaitingConfirm) {
    const pending = nurseState.awaitingConfirm;
    nurseState.awaitingConfirm = null;
    if (/\b(yes|yeah|yep|sure|ok|okay|y)\b/.test(text)) {
      nurseFillRegistrationForm(pending.disease);
      nurseAddBotMessage(
        `Done — I've filled in <strong>${escHtml(pending.disease)}</strong> on the registration form. Just add the patient's name and tap "Create token" when ready.`
      );
      nurseShowQuickReplies(["Thanks!", "Ask another symptom"]);
      return;
    }
    nurseAddBotMessage("No problem — you can fill the form manually anytime. Anything else I can help with?");
    nurseShowQuickReplies(nurseQuickStarters);
    return;
  }

  // 2) Emergency words — always check first
  if (nurseEmergencyWords.some((w) => text.includes(w))) {
    nurseAddBotMessage(
      "⚠️ That sounds urgent. Please tell the reception desk right away, or tick <strong>Emergency priority</strong> when registering so you're seen immediately."
    );
    nurseShowQuickReplies(["Continue with symptoms", "Visiting hours?"]);
    return;
  }

  // 3) Token tracking shortcut
  if (text.includes("track") || text.includes("my token")) {
    nurseAddBotMessage(
      "Sure — head to the <strong>Patient Kiosk</strong> tab and enter your token number in the Token Tracker. I can't look it up from here, but that screen updates live."
    );
    nurseShowQuickReplies(nurseQuickStarters);
    return;
  }

  // 4) Symptom matching
  const matchedSymptom = nurseSymptomMap.find((entry) => entry.keys.some((k) => text.includes(k)));
  if (matchedSymptom) {
    const route = typeof getRoute === "function" ? getRoute(matchedSymptom.disease) : null;
    nurseRespondWithRoute(matchedSymptom.disease, route);
    return;
  }

  // 5) FAQ matching
  const matchedFaq = nurseFaqs.find((entry) => entry.keys.some((k) => text.includes(k)));
  if (matchedFaq) {
    nurseAddBotMessage(matchedFaq.reply);
    nurseShowQuickReplies(nurseQuickStarters);
    return;
  }

  // 6) Fallback
  nurseAddBotMessage(
    "I didn't quite catch that. You can describe a symptom (like \"fever\" or \"chest pain\"), or ask about visiting hours, tokens, or what to bring."
  );
  nurseShowQuickReplies(nurseQuickStarters);
}

function nurseRespondWithRoute(disease, route) {
  if (!route) {
    nurseAddBotMessage(`Got it — that sounds like it falls under <strong>${escHtml(disease)}</strong>. Please mention this to the reception desk.`);
    nurseShowQuickReplies(nurseQuickStarters);
    return;
  }

  nurseAddBotMessage(
    `Based on what you described, this looks like <strong>${escHtml(disease)}</strong>.` +
    `<div class="nurse-msg-route">
       <strong>${escHtml(route.department)}</strong>
       <div>👨‍⚕️ ${escHtml(route.doctor)}</div>
       <div>📍 ${escHtml(route.room)}</div>
     </div>`
  );

  nurseAddBotMessage("Would you like me to pre-fill this on the registration form for you?");
  nurseState.awaitingConfirm = { disease };
  nurseShowQuickReplies(["Yes, fill it in", "No thanks"]);
}

function nurseFillRegistrationForm(disease) {
  // Works on whichever view is active — fills receptionist intake form if present,
  // otherwise the patient self-register disease dropdown.
  const recSelect = document.getElementById("patient-disease");
  const ptSelect = document.getElementById("pt-disease-input");
  const recActive = document.getElementById("view-receptionist")?.classList.contains("active");

  if (recSelect && recActive) {
    recSelect.value = disease;
    if (typeof syncDepartmentFromDisease === "function") syncDepartmentFromDisease();
    recSelect.closest(".panel")?.scrollIntoView({ behavior: "smooth", block: "center" });
  } else if (ptSelect) {
    ptSelect.value = disease;
    ptSelect.closest(".panel")?.scrollIntoView({ behavior: "smooth", block: "center" });
  } else if (recSelect) {
    recSelect.value = disease;
    if (typeof syncDepartmentFromDisease === "function") syncDepartmentFromDisease();
  }
}
