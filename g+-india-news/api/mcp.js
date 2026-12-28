import { HttpError, ORIGIN, aiAccess, firestore, readBody, send, unseal } from "../connector/core.js";
import { INSTRUCTIONS, TOOLS, runTool } from "../connector/tools.js";

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const refuse = (res) => send(res, 401, { error: "invalid_token" }, { "WWW-Authenticate": `Bearer error="invalid_token", resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"` });

// MCP over streamable HTTP, stateless: one JSON answer per request.
export default async function handler(req, res) {
  let id = null;
  try {
    const session = unseal("access", /^Bearer (.+)$/i.exec(req.headers.authorization ?? "")?.[1] ?? "");
    if (!session) return refuse(res);
    if (req.method !== "POST") return send(res, 405, undefined, { Allow: "POST" });
    const msg = await readBody(req);
    if (Array.isArray(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return send(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } });
    if (msg.id === undefined) return send(res, 202);
    id = msg.id;
    const reply = (result) => send(res, 200, { jsonrpc: "2.0", id, result });
    if (msg.method === "initialize") {
      const asked = msg.params?.protocolVersion;
      return reply({ protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[1], capabilities: { tools: {} }, serverInfo: { name: "gplus-india-news", title: "G+ India News", version: "1.0.0" }, instructions: INSTRUCTIONS });
    }
    if (msg.method === "ping") return reply({});
    if (msg.method === "tools/list") return reply({ tools: TOOLS });
    if (msg.method !== "tools/call") return send(res, 200, { jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown method" } });

    const db = firestore(session.id);
    try {
      const access = await aiAccess(db, session.uid); // on every call, so a removed account stops at once
      const result = await runTool(msg.params?.name, msg.params?.arguments ?? {}, { db, access, uid: session.uid, name: session.name });
      return reply({ content: [{ type: "text", text: JSON.stringify(result) }] });
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      if (e.status === 401) return refuse(res);
      return reply({ isError: true, content: [{ type: "text", text: e.message }] });
    }
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { error: e.code, error_description: e.message });
    console.error(e);
    send(res, 500, { jsonrpc: "2.0", id, error: { code: -32603, message: "Something went wrong." } });
  }
}
