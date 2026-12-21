# Open Agentic Helpdesk

A public, open-source **open agentic website** built for the
[Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/)
(Cognizant, with Cognizant AI Lab, MIT NANDA, Mozilla Otari, and AWS),
following the Minimum Viable Specification for a Worldwide Agentic Web
(MVP profile 0.3) in the
[cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web)
repository.

Built by **Agus Kurniawan**, Front-End Developer & IT Support,
Tangerang Selatan, Indonesia. The project agentifies a real skill:
everyday IT support triage for small offices, schools, and home users.

## What it is

A multi-agent network that runs entirely in the visitor's browser:

- `helpdesk_front_agent` (front agent) reads the symptom and delegates.
- `network_specialist` — Wi-Fi, LAN, router, DNS, connectivity.
- `hardware_specialist` — power, printer, display, battery.
- `software_specialist` — slow computers, application and browser errors.
- `account_security_specialist` — locked accounts, passwords, phishing.

Answers are grounded in a published local knowledge base
(`data/knowledge.json`, English and Indonesian keywords). The runtime
never invents steps: an unmatched symptom gets an honest reply listing
the known topics. Agents never ask for passwords or verification codes.

## Published artifacts (spec section 3.3)

| File | Purpose |
| --- | --- |
| `agent-manifest.json` | Public index: network name, `front_man`, definition location, router metadata, peer policy, site actions, execution limits |
| `helpdesk_triage.network.json` | Resolved data-only network definition (Neuro SAN data model serialized as JSON): agents, instructions, invocation schemas |
| `links.json` | Peer-network link map (empty by default; visitors can load any peer by URL with consent) |
| `runtime/runtime.js` | Browser runtime: validation, delegation, bounded history, local inference, optional BYOK, peer loading |
| `index.html` + `app.js` + `styles.css` | Interaction interface, BYOK settings, peer loader, ticket-summary site action |
| `data/knowledge.json` | Inspectable grounded knowledge base |
| `.well-known/agent-card.json` | Optional discovery metadata |

## Inference: local by default, BYOK optional

No key is required. The default router is a local deterministic engine
over the published knowledge base, so the site host pays nothing and the
demo works for every judge. Visitors may optionally configure any
OpenAI-compatible router and model (bring your own key). The key stays
in page memory only, is sent only to the visitor's chosen router, and is
never stored, logged, or sent to peer sites. Reloading erases it.

## Interacting with other agentic websites

- **Being called:** other runtimes resolve this site's folder URL plus
  `/helpdesk_triage`, fetch `agent-manifest.json`, and load the published
  definition. Public files are served with CORS enabled (`_headers`
  included for Netlify/Cloudflare Pages; GitHub Pages also sends
  `Access-Control-Allow-Origin: *`).
- **Calling peers:** the page accepts a peer network URL, asks for
  explicit consent naming the origin, fetches the peer manifest without
  credentials, requires an exact network-name match, and validates the
  definition before anything runs. It fails closed on any mismatch.

## Run locally

```bash
python3 -m http.server 8080 --directory .
# open http://127.0.0.1:8080/
node tests/run-tests.mjs
```

## Deploy

Any static HTTPS host works (GitHub Pages, Netlify, Cloudflare Pages).
No build step, no server code, no environment variables.

## License

MIT. See `LICENSE`.
