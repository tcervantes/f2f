const CLOUDFLARE_ICE = /^(stun:stun\.cloudflare\.com:3478|turn:turn\.cloudflare\.com:(3478|443|80)\?transport=(udp|tcp)|turns:turn\.cloudflare\.com:(5349|443)\?transport=tcp)$/;
const METERED_ICE = /^(stun|turns?):(?:[a-z0-9-]+\.)+metered\.(?:ca|live):(?:80|443|3478|5349)(?:\?transport=(udp|tcp))?$/;

export function filterIceServers(value, allowedUrl) {
  if (!Array.isArray(value)) return [];
  return value.flatMap(server => {
    const urls = (Array.isArray(server?.urls) ? server.urls : [server?.urls])
      .filter(url => typeof url === "string" && allowedUrl.test(url));
    const stun = urls.filter(url => url.startsWith("stun:"));
    const turn = urls.filter(url => url.startsWith("turn"));
    const results = stun.length ? [{ urls: stun }] : [];
    if (turn.length && typeof server.username === "string" && server.username
        && typeof server.credential === "string" && server.credential) {
      results.push({ urls: turn, username: server.username, credential: server.credential });
    }
    return results;
  });
}

async function providerJson(url, init) {
  const response = await fetch(url, {
    ...init,
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("TURN provider request failed");
  return response.json();
}

async function cloudflare(env, ttl) {
  const key = encodeURIComponent(env.TURN_KEY_ID);
  const response = await providerJson(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${key}/credentials/generate-ice-servers`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${env.TURN_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl }),
    },
  );
  return filterIceServers(response.iceServers, CLOUDFLARE_ICE);
}

async function metered(env, ttl) {
  const createUrl = new URL(`https://${env.METERED_APP}.metered.live/api/v1/turn/credential`);
  createUrl.searchParams.set("secretKey", env.METERED_SECRET_KEY);
  const { apiKey } = await providerJson(createUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ expiryInSeconds: ttl, label: "face-to-face-text ephemeral seat" }),
  });
  if (typeof apiKey !== "string" || !apiKey) throw new Error("Missing credential API key");
  const credentialsUrl = new URL(`https://${env.METERED_APP}.metered.live/api/v1/turn/credentials`);
  credentialsUrl.searchParams.set("apiKey", apiKey);
  return filterIceServers(await providerJson(credentialsUrl), METERED_ICE);
}

export function turnProvider(env) {
  if (env.TURN_PROVIDER === "cloudflare" && env.TURN_KEY_ID && env.TURN_API_TOKEN
      && (env.CLOUDFLARE_HARD_CAP_CONFIRMED === "true"
        || env.CLOUDFLARE_OVERAGE_ACCEPTED === "true")) {
    return { name: "cloudflare", issue: ttl => cloudflare(env, ttl) };
  }
  if (env.TURN_PROVIDER === "metered" && env.METERED_HARD_CAP_CONFIRMED === "true"
      && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(env.METERED_APP ?? "") && env.METERED_SECRET_KEY) {
    return { name: "metered", issue: ttl => metered(env, ttl) };
  }
  return null;
}
