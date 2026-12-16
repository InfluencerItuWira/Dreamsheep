import http from "node:http";

export function startHealthServer({ port = 8080, host = "127.0.0.1", commandToken = "", getStatus = () => ({ ok: true }), getCommand = null }) {
  const server = http.createServer(async (request, response) => {
    const suppliedToken = request.headers.authorization?.replace(/^Bearer\s+/i, "");
    const commandAuthorized = Boolean(commandToken) && suppliedToken === commandToken;
    if (request.method === "GET" && request.url === "/health") {
      const status = getStatus();
      response.writeHead(status.ok ? 200 : 503, { "content-type": "application/json" });
      response.end(JSON.stringify(status));
      return;
    }
    const commandMatch = request.url?.match(/^\/commands\/([^/]+)$/);
    if (request.method === "GET" && commandMatch && getCommand) {
      if (!commandAuthorized) { response.writeHead(401, { "content-type": "application/json" }); response.end(JSON.stringify({ error: "Unauthorized" })); return; }
      const command = await getCommand(commandMatch[1]);
      response.writeHead(command ? 200 : 404, { "content-type": "application/json" });
      response.end(JSON.stringify(command || { error: "Command not found" }));
      return;
    }
    response.writeHead(404); response.end();
  });
  server.listen(port, host);
  return server;
}
