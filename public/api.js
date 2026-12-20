"use strict";

async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { "Content-Type": "application/json", ...options.headers } });
  if (!response.ok) {
    let message = `Request failed (${response.status}).`;
    if (response.headers.get("content-type")?.includes("application/json")) {
      const body = await response.json();
      message = body.error || message;
    }
    throw new Error(message);
  }
  return response.status === 204 ? null : response.json();
}
