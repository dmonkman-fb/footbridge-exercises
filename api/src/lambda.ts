import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { handle } from "./app.js";
import { config } from "./config.js";

/** API Gateway (HTTP API, payload v2) → app adapter. */
export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  const headers: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(event.headers ?? {})) headers[k.toLowerCase()] = v;
  if (event.cookies?.length) headers.cookie = event.cookies.join("; ");
  const query: Record<string, string> = {};
  for (const [k, v] of Object.entries(event.queryStringParameters ?? {})) if (v !== undefined) query[k] = v;
  const body = event.body ? (event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body) : "";

  // Without a custom domain, the app URL is the CloudFront address the request came through.
  if (!process.env.APP_URL && headers["x-app-host"]) config.appUrl = `https://${headers["x-app-host"]}`;

  const res = await handle({ method: event.requestContext.http.method, path: event.rawPath, query, headers, body });
  const isBinary = Buffer.isBuffer(res.body);
  return {
    statusCode: res.status,
    headers: res.headers,
    cookies: res.cookies,
    body: isBinary ? (res.body as Buffer).toString("base64") : (res.body as string | undefined) ?? "",
    isBase64Encoded: isBinary,
  };
}
