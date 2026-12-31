// Stands in for Resend in the tests: keeps what it is sent, and sends nothing.
// A message that says "refuse this" is refused. GET /sent lists the rest.
import { createServer } from "node:http";

const sent = new Map();

createServer((req, res) => {
  const answer = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.method === "GET") return answer(200, [...sent.values()]);

  let text = "";
  req.on("data", (chunk) => (text += chunk));
  req.on("end", () => {
    const body = JSON.parse(text);
    if (body.text.includes("refuse this")) {
      return answer(403, { name: "validation_error", message: "Refused" });
    }
    // one email per key, as Resend does
    const key = req.headers["idempotency-key"];
    if (!sent.has(key)) sent.set(key, { key, ...body });
    answer(200, { id: key });
  });
}).listen(Number(process.argv[2]));
