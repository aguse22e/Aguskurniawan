import { loadLocalSite, loadPeerNetwork } from "./runtime/runtime.js";

const $ = id => document.getElementById(id);
let runtime = null;
let lastResult = null;
let lastMessage = "";

function addMessage(kind, who, text, trace) {
  const div = document.createElement("div");
  div.className = "msg " + kind;
  const head = document.createElement("span");
  head.className = "who";
  head.textContent = who;
  div.append(head, document.createTextNode(text));
  if (trace?.length) {
    const t = document.createElement("span");
    t.className = "trace";
    t.textContent = "Delegation trace: " + trace.map(s => `${s.agent} — ${s.action}`).join(" → ");
    div.append(t);
  }
  $("chat-log").append(div);
  div.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function ask(message) {
  if (!runtime || !message.trim()) return;
  lastMessage = message;
  addMessage("user", "you", message);
  try {
    lastResult = await runtime.run(message);
    addMessage("agent", lastResult.agent, lastResult.answer, lastResult.trace);
    $("ticket-button").disabled = false;
  } catch (err) {
    addMessage("agent", "runtime", "Error: " + err.message);
  }
}

loadLocalSite("./").then(rt => {
  runtime = rt;
  $("network-status").textContent =
    `Network "${rt.manifest.networks[0].name}" loaded and validated in your browser. ` +
    `Front agent: ${rt.frontAgent}. ${rt.agents().length} agents, ` +
    `${rt.knowledge.topics.length} grounded knowledge topics.`;
  for (const agent of rt.agents()) {
    const li = document.createElement("li");
    const b = document.createElement("b");
    b.textContent = agent.name + (agent.name === rt.frontAgent ? " (front agent)" : "");
    const span = document.createElement("span");
    span.textContent = agent.function.description;
    li.append(b, span);
    $("agent-list").append(li);
  }
  addMessage("agent", rt.frontAgent,
    "Hello, I am the front agent. Describe an IT problem and I will delegate it to the right specialist. I answer only from the published knowledge base and I will never ask for your password or a verification code.");
  const demo = new URLSearchParams(location.search).get("demo");
  if (demo) ask(demo);
}).catch(err => {
  $("network-status").textContent = "Failed to load the agent network: " + err.message;
});

$("chat-form").addEventListener("submit", e => {
  e.preventDefault();
  const value = $("chat-input").value;
  $("chat-input").value = "";
  ask(value);
});
document.querySelectorAll("[data-prompt]").forEach(btn =>
  btn.addEventListener("click", () => ask(btn.dataset.prompt)));

// Registered site action: create_ticket_summary (declared in the manifest).
$("ticket-button").addEventListener("click", () => {
  if (!lastResult) return;
  const ticket = {
    action: "create_ticket_summary",
    symptom: lastMessage,
    category: lastResult.category,
    handled_by: lastResult.agent,
    topic: lastResult.topic ?? null,
    created_at: new Date().toISOString(),
    note: "Draft only, created locally in this page. Nothing was sent anywhere.",
  };
  const out = $("ticket-output");
  out.hidden = false;
  out.textContent = JSON.stringify(ticket, null, 2);
});

$("byok-form").addEventListener("submit", e => {
  e.preventDefault();
  try {
    runtime.setByok({ routerUrl: $("byok-url").value.trim(), model: $("byok-model").value.trim(), key: $("byok-key").value });
    $("byok-key").value = "";
    $("byok-status").textContent = "BYOK active. Key held in page memory only; reload or clear to erase it.";
    $("mode-label").textContent = "Mode: visitor-configured router (BYOK)";
  } catch (err) {
    $("byok-status").textContent = "Error: " + err.message;
  }
});
$("byok-clear").addEventListener("click", () => {
  runtime?.clearByok();
  $("byok-key").value = "";
  $("byok-status").textContent = "Key cleared. Local grounded mode is active.";
  $("mode-label").textContent = "Mode: local grounded runtime (no key)";
});

$("peer-form").addEventListener("submit", async e => {
  e.preventDefault();
  const out = $("peer-output");
  out.hidden = false;
  const peerUrl = $("peer-url").value.trim();
  let origin;
  try { origin = new URL(peerUrl).origin; } catch { out.textContent = "Error: that is not a valid URL."; return; }
  // Consent before any third-party contact (spec 3.2 step 4).
  const consent = confirm(
    `Contact ${origin} to fetch its public agent-manifest.json and network definition?\n\n` +
    "Only public files are fetched, without credentials. Your key, if configured, is never sent to the peer.");
  if (!consent) { out.textContent = "Peer contact cancelled. Nothing was fetched."; return; }
  out.textContent = "Fetching and validating peer network…";
  try {
    const peer = await loadPeerNetwork(peerUrl);
    out.textContent = JSON.stringify({
      peer_network: peer.entry.name,
      front_agent: peer.entry.front_man,
      definition_url: peer.definitionUrl,
      agents: peer.network.tools.map(a => a.name),
      status: "validated; ready to run in this browser under your inference settings",
    }, null, 2);
  } catch (err) {
    out.textContent = "Peer load failed closed: " + err.message;
  }
});
