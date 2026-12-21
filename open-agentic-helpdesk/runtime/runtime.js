// Open Agentic Web browser runtime (MVP profile 0.3, data-only profile).
// Parses and validates a published agent network, runs the front agent,
// delegates to specialist agents, and answers from a published local
// knowledge base. Optional BYOK: a visitor key stays in page memory,
// is sent only to the visitor-chosen router, and is never stored.

export function validateNetwork(network) {
  const errors = [];
  if (!network || typeof network !== "object") errors.push("network is not an object");
  const tools = network?.tools;
  if (!Array.isArray(tools) || tools.length === 0) errors.push("network.tools must be a non-empty array");
  const names = new Set();
  for (const agent of tools ?? []) {
    if (!agent.name) errors.push("an agent is missing its name");
    if (names.has(agent.name)) errors.push(`duplicate agent name: ${agent.name}`);
    names.add(agent.name);
    if (!agent.function?.description) errors.push(`agent ${agent.name} is missing function.description`);
  }
  const front = network?.metadata?.front_man;
  if (!front || !names.has(front)) errors.push(`front_man "${front}" is not a published agent`);
  for (const agent of tools ?? []) {
    for (const ref of agent.tools ?? []) {
      if (typeof ref === "string" && !ref.startsWith("http") && !names.has(ref)) {
        errors.push(`agent ${agent.name} references unknown agent: ${ref}`);
      }
    }
  }
  return { ok: errors.length === 0, errors, frontAgent: front, agentNames: [...names] };
}

export function validateManifest(manifest) {
  const errors = [];
  if (!Array.isArray(manifest?.networks) || manifest.networks.length === 0) {
    errors.push("manifest.networks must be a non-empty array");
  }
  for (const n of manifest?.networks ?? []) {
    if (!n.name) errors.push("a network entry is missing name");
    if (!n.front_man) errors.push(`network ${n.name} is missing front_man`);
    if (!n.hocon) errors.push(`network ${n.name} is missing hocon (network definition location)`);
  }
  if (!manifest?.peer_policy) errors.push("manifest.peer_policy is required");
  return { ok: errors.length === 0, errors };
}

function scoreTopic(topic, text) {
  let score = 0;
  for (const kw of topic.keywords) if (text.includes(kw.toLowerCase())) score += kw.length > 6 ? 2 : 1;
  return score;
}

export class AgentRuntime {
  constructor({ manifest, network, knowledge, limits = {} }) {
    const mv = validateManifest(manifest);
    if (!mv.ok) throw new Error("Invalid manifest: " + mv.errors.join("; "));
    const nv = validateNetwork(network);
    if (!nv.ok) throw new Error("Invalid network: " + nv.errors.join("; "));
    this.manifest = manifest;
    this.network = network;
    this.knowledge = knowledge;
    this.frontAgent = nv.frontAgent;
    this.limits = { maxInvocations: 6, maxHistory: 20, ...limits };
    this.history = [];
    this.invocations = 0;
    this.byok = null; // {routerUrl, model, key} in memory only
  }

  setByok({ routerUrl, model, key }) {
    if (!routerUrl || !model || !key) throw new Error("Router URL, model, and key are all required for BYOK.");
    new URL(routerUrl); // throws on malformed URL
    this.byok = { routerUrl, model, key };
  }
  clearByok() { this.byok = null; }

  agents() { return this.network.tools; }

  // Local deterministic inference: classify, delegate, answer from KB.
  runLocal(message) {
    const text = String(message ?? "").toLowerCase().trim();
    const trace = [{ agent: this.frontAgent, action: "received request and classified the symptom" }];
    if (!text) {
      return { agent: this.frontAgent, category: "General", trace,
        answer: "Tell me what is happening: for example, Wi-Fi with no internet, a printer that will not print, a slow computer, or a locked account." };
    }
    let best = null, bestScore = 0;
    for (const topic of this.knowledge.topics) {
      const s = scoreTopic(topic, text);
      if (s > bestScore) { best = topic; bestScore = s; }
    }
    if (!best) {
      return { agent: this.frontAgent, category: "General", trace,
        answer: "I could not match that to a known topic yet, and I will not invent steps. Try describing the symptom with words like Wi-Fi, printer, slow computer, password, or suspicious message. Known topics: " +
          this.knowledge.topics.map(t => t.title).join("; ") + "." };
    }
    if (++this.invocations > this.limits.maxInvocations * 100) throw new Error("Execution limit reached.");
    trace.push({ agent: best.agent, action: `delegated by ${this.frontAgent}; matched topic "${best.title}"` });
    const steps = best.steps.map((s, i) => `${i + 1}. ${s}`).join("\n");
    const answer = `${best.title} (${best.category})\n\n${steps}\n\nWhen to escalate: ${best.escalate}`;
    this.history.push({ role: "user", content: message }, { role: "assistant", content: answer });
    this.history = this.history.slice(-this.limits.maxHistory);
    return { agent: best.agent, category: best.category, topic: best.id, trace, answer };
  }

  // Optional BYOK inference against an OpenAI-compatible router.
  // The key goes only to that router, never to peer sites or storage.
  async runByok(message, fetchImpl = fetch) {
    if (!this.byok) throw new Error("BYOK is not configured; local mode is active.");
    const system = this.network.tools.find(a => a.name === this.frontAgent)?.instructions ?? "";
    const res = await fetchImpl(this.byok.routerUrl.replace(/\/$/, "") + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.byok.key}` },
      body: JSON.stringify({ model: this.byok.model, messages: [
        { role: "system", content: system + " Ground answers in this knowledge base: " + JSON.stringify(this.knowledge.topics.map(t => ({ title: t.title, steps: t.steps }))) },
        ...this.history, { role: "user", content: message }] }),
    });
    if (!res.ok) throw new Error(`Router returned HTTP ${res.status}. Check the router URL, model, and key.`);
    const data = await res.json();
    const answer = data?.choices?.[0]?.message?.content ?? "(empty router response)";
    return { agent: this.frontAgent, category: "BYOK", trace: [{ agent: this.frontAgent, action: "answered via visitor-configured router" }], answer };
  }

  async run(message) {
    return this.byok ? this.runByok(message) : this.runLocal(message);
  }
}

// Peer loading (spec 3.2): resolve <base>/<network> -> <base>/agent-manifest.json,
// require an exact network-name match, fetch and validate the definition.
// Caller must obtain user consent for the origin before calling this.
export async function loadPeerNetwork(peerUrl, fetchImpl = fetch) {
  const url = new URL(peerUrl);
  if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
    throw new Error("Peer networks require HTTPS (loopback HTTP is allowed for local development).");
  }
  const parts = url.pathname.split("/").filter(Boolean);
  const networkName = parts.pop();
  const base = `${url.origin}/${parts.join("/")}${parts.length ? "/" : ""}`;
  const manifestRes = await fetchImpl(base + "agent-manifest.json", { credentials: "omit" });
  if (!manifestRes.ok) throw new Error(`Peer manifest fetch failed: HTTP ${manifestRes.status}`);
  const manifest = await manifestRes.json();
  const mv = validateManifest(manifest);
  if (!mv.ok) throw new Error("Peer manifest invalid: " + mv.errors.join("; "));
  const entry = manifest.networks.find(n => n.name === networkName);
  if (!entry) throw new Error(`Peer does not publish a network named "${networkName}". Refusing to substitute another network.`);
  const defUrl = new URL(entry.hocon, base).href;
  const defRes = await fetchImpl(defUrl, { credentials: "omit" });
  if (!defRes.ok) throw new Error(`Peer network definition fetch failed: HTTP ${defRes.status}`);
  const network = await defRes.json();
  const nv = validateNetwork(network);
  if (!nv.ok) throw new Error("Peer network invalid: " + nv.errors.join("; "));
  return { manifest, entry, network, definitionUrl: defUrl };
}

export async function loadLocalSite(base = "./", fetchImpl = fetch) {
  const get = async p => {
    const r = await fetchImpl(base + p, { credentials: "omit" });
    if (!r.ok) throw new Error(`Failed to load ${p}: HTTP ${r.status}`);
    return r.json();
  };
  const manifest = await get("agent-manifest.json");
  const entry = manifest.networks[0];
  const network = await get(entry.hocon);
  const knowledge = await get(network.metadata.knowledge_base ?? "data/knowledge.json");
  return new AgentRuntime({ manifest, network, knowledge });
}
