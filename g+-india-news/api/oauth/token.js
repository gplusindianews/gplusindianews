import { HttpError, aiAccess, firestore, post, refreshSignIn, seal, send, sha256url, unseal } from "../../connector/core.js";

export default post(async (_req, res, body) => {
  let grant;
  if (body.grant_type === "authorization_code") {
    grant = unseal("code", body.code);
    if (!grant || grant.client !== body.client_id || grant.uri !== body.redirect_uri || sha256url(String(body.code_verifier ?? "")) !== grant.challenge) throw new HttpError(400, "invalid_grant", "The code is not valid or has expired.");
  } else if (body.grant_type === "refresh_token") {
    grant = unseal("refresh", body.refresh_token);
    if (!grant || grant.client !== body.client_id) throw new HttpError(400, "invalid_grant", "Connect again.");
  } else throw new HttpError(400, "unsupported_grant_type", "Unsupported grant type.");

  const who = await refreshSignIn(grant.rt);
  try {
    await aiAccess(firestore(who.idToken), who.uid);
  } catch (e) {
    throw e.status === 403 ? new HttpError(400, "invalid_grant", e.message) : e;
  }
  const { service, client } = grant;
  send(res, 200, {
    access_token: seal("access", { id: who.idToken, uid: who.uid, name: `${who.name} via ${service}`, exp: who.exp }),
    token_type: "Bearer", expires_in: Math.max(60, Math.floor((who.exp - Date.now()) / 1000) - 60),
    refresh_token: seal("refresh", { rt: who.refreshToken, service, client }), scope: "newsroom",
  });
});
