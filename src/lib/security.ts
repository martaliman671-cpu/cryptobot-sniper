export function assertSameOriginForMutation(req: Request) {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return;
  }

  const origin = req.headers.get("origin");
  if (!origin) {
    // Non-browser clients may not send Origin.
    return;
  }

  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    const err = new Error("FORBIDDEN");
    (err as any).code = "FORBIDDEN";
    throw err;
  }

  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!host) {
    const err = new Error("FORBIDDEN");
    (err as any).code = "FORBIDDEN";
    throw err;
  }

  const normalizeHostname = (value: string): string => {
    const h = value.trim().toLowerCase();
    if (h === "127.0.0.1" || h === "::1") return "localhost";
    return h;
  };

  const parseHost = (value: string): { hostname: string; port: string } => {
    const trimmed = value.trim().toLowerCase();
    // Basic host parsing for common forms: host:port, [::1]:3000, host
    if (trimmed.startsWith("[")) {
      const closeIdx = trimmed.indexOf("]");
      const hostPart = closeIdx >= 0 ? trimmed.slice(1, closeIdx) : trimmed;
      const portPart = closeIdx >= 0 && trimmed[closeIdx + 1] === ":" ? trimmed.slice(closeIdx + 2) : "";
      return { hostname: normalizeHostname(hostPart), port: portPart };
    }
    const parts = trimmed.split(":");
    if (parts.length > 1) {
      const port = parts.pop() ?? "";
      return { hostname: normalizeHostname(parts.join(":")), port };
    }
    return { hostname: normalizeHostname(trimmed), port: "" };
  };

  const originHost = parseHost(originUrl.host);
  const requestHost = parseHost(host);

  // Allow localhost / 127.0.0.1 / ::1 as equivalent hostnames in local dev.
  // If port is present on both sides, require exact match.
  const sameHostname = originHost.hostname === requestHost.hostname;
  const samePort = !originHost.port || !requestHost.port || originHost.port === requestHost.port;
  if (!sameHostname || !samePort) {
    const err = new Error("FORBIDDEN");
    (err as any).code = "FORBIDDEN";
    throw err;
  }

  const forwardedProto = req.headers.get("x-forwarded-proto");
  if (forwardedProto && originUrl.protocol.replace(":", "") !== forwardedProto.toLowerCase()) {
    const err = new Error("FORBIDDEN");
    (err as any).code = "FORBIDDEN";
    throw err;
  }
}
