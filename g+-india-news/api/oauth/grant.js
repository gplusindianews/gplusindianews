import { aiAccess, checkAuthorize, firestore, post, refreshSignIn, seal, send } from "../../connector/core.js";

// Called by the /connect page. First without `allow`, to show what is being
// granted; then with it, to get the address that finishes the connection.
export default post(async (_req, res, body) => {
  const p = body.params ?? {};
  const service = checkAuthorize(p);
  if (!body.refreshToken) return send(res, 200, { service });
  const who = await refreshSignIn(body.refreshToken);
  const { owner, blocked } = await aiAccess(firestore(who.idToken), who.uid);
  if (body.allow !== true) return send(res, 200, { service, email: who.email, owner, blocked });
  const to = new URL(p.redirect_uri);
  to.searchParams.set("code", seal("code", { rt: who.refreshToken, service, client: p.client_id, uri: p.redirect_uri, challenge: p.code_challenge, exp: Date.now() + 120_000 }));
  if (p.state) to.searchParams.set("state", String(p.state));
  send(res, 200, { redirect: to.toString() });
});
