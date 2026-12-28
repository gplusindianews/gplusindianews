import { HttpError, post, seal, send, serviceFor } from "../../connector/core.js";

// Dynamic client registration. The client id carries its own sealed record.
export default post(async (_req, res, body) => {
  // Addresses that are not Claude's or ChatGPT's are left out, so no sign-in can be sent there.
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.slice(0, 20).filter((uri) => typeof uri === "string" && serviceFor(uri)) : [];
  if (uris.length === 0) throw new HttpError(400, "invalid_redirect_uri", "Only Claude and ChatGPT can connect.");
  send(res, 201, {
    client_id: seal("client", { uris }), client_id_issued_at: Math.floor(Date.now() / 1000), redirect_uris: uris,
    client_name: String(body.client_name ?? serviceFor(uris[0])).slice(0, 80),
    token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
  });
});
