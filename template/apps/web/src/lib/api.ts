import { isAuthRoutePath } from '@starter/shared/auth'

const defaultApiUrl = 'http://localhost:3761'
const LOCAL_API_ORIGIN = 'http://localhost:3761'
const SERVICE_BINDING_ORIGIN = 'https://starter-app-api.internal'

export type ApiServiceBinding = {
  fetch: typeof fetch
}

export function resolveApiBaseUrl(rawUrl: string | undefined): string {
  const trimmed = rawUrl?.trim()
  const configured = trimmed && trimmed.length > 0 ? trimmed : defaultApiUrl
  return configured.replace(/\/+$/, '')
}

export function getApiBaseUrl(): string {
  return resolveApiBaseUrl(import.meta.env.VITE_API_URL)
}

export function stripApiPrefix(pathname: string): string {
  const stripped = pathname.replace(/^\/api(?=\/|$)/, '')
  return stripped.startsWith('/') ? stripped : `/${stripped}`
}

export function extractApiEnvBindings(env: unknown): {
  apiBinding: ApiServiceBinding | null
  apiOrigin: string | null
} {
  if (!env || typeof env !== 'object') {
    return { apiBinding: null, apiOrigin: null }
  }
  const record = env as { API?: ApiServiceBinding; API_ORIGIN?: unknown }
  const apiBinding = record.API && typeof record.API.fetch === 'function' ? record.API : null
  const apiOrigin =
    typeof record.API_ORIGIN === 'string' && record.API_ORIGIN.trim()
      ? record.API_ORIGIN.trim()
      : null
  return { apiBinding, apiOrigin }
}

export async function resolveProxyApiOrigin(override?: string | null): Promise<string> {
  const trimmed = override?.trim()
  if (trimmed) return trimmed.replace(/\/+$/, '')

  const procOrigin =
    typeof process !== 'undefined' && process.env?.API_ORIGIN ? process.env.API_ORIGIN.trim() : ''
  if (procOrigin) return procOrigin.replace(/\/+$/, '')

  return LOCAL_API_ORIGIN
}

function buildUpstreamHeaders(request: Request, incomingUrl: URL): Headers {
  const headers = new Headers(request.headers)
  headers.delete('host')

  if (!headers.has('x-forwarded-host') && incomingUrl.host) {
    headers.set('x-forwarded-host', incomingUrl.host)
  }
  if (!headers.has('x-forwarded-proto') && incomingUrl.protocol) {
    headers.set('x-forwarded-proto', incomingUrl.protocol.replace(/:$/, ''))
  }

  return headers
}

const MISSING_WORKER_BODY_RE = /^Worker\s+"[^"]+"\s+not found\.$/

export function isMissingLocalServiceBindingResponse(
  response: Response,
  bodyText: string,
): boolean {
  if (response.status !== 503) return false
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.includes('text/plain')) return false
  return MISSING_WORKER_BODY_RE.test(bodyText.trim())
}

export async function fetchApiUpstream({
  path,
  method = 'GET',
  headers,
  body,
  apiBindingOverride,
  apiOriginOverride,
  signal,
}: {
  path: string
  method?: string
  headers: Headers
  body?: ArrayBuffer | undefined
  apiBindingOverride?: ApiServiceBinding | null
  apiOriginOverride?: string | null
  signal?: AbortSignal
}): Promise<Response> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const init: RequestInit = {
    method,
    headers,
    body: body && body.byteLength > 0 ? body : undefined,
    redirect: 'manual',
    signal,
  }

  const apiBinding = apiBindingOverride ?? null
  if (apiBinding && typeof apiBinding.fetch === 'function') {
    const response = await apiBinding.fetch(
      new Request(`${SERVICE_BINDING_ORIGIN}${normalizedPath}`, init),
    )
    if (
      response.status === 503 &&
      (response.headers.get('content-type')?.toLowerCase() ?? '').includes('text/plain')
    ) {
      const bodyText = await response.clone().text()
      if (isMissingLocalServiceBindingResponse(response, bodyText)) {
        await response.body?.cancel().catch(() => {})
        const origin = await resolveProxyApiOrigin(apiOriginOverride)
        return fetch(`${origin}${normalizedPath}`, init)
      }
    }
    return response
  }

  const origin = await resolveProxyApiOrigin(apiOriginOverride)
  return fetch(`${origin}${normalizedPath}`, init)
}

function copySetCookieHeaders(upstreamHeaders: Headers, targetHeaders: Headers): boolean {
  const setCookies =
    typeof upstreamHeaders.getSetCookie === 'function' ? upstreamHeaders.getSetCookie() : []

  if (setCookies.length > 0) {
    targetHeaders.delete('set-cookie')
    for (const cookie of setCookies) {
      targetHeaders.append('Set-Cookie', cookie)
    }
    return true
  }

  return targetHeaders.has('set-cookie')
}

/**
 * Same-origin `/api/$` proxy: forward incoming `Cookie` and origin headers to `apps/api`
 * (via Service Binding or `API_ORIGIN`), copy all `Set-Cookie` values via `getSetCookie()`,
 * and enforce `Cache-Control: private, no-store` on `/api/auth/*` or `Set-Cookie` responses.
 */
export async function proxyToApi({
  request,
  apiBindingOverride,
  apiOriginOverride,
}: {
  request: Request
  apiBindingOverride?: ApiServiceBinding | null
  apiOriginOverride?: string | null
}): Promise<Response> {
  const incomingUrl = new URL(request.url)
  const strippedPath = stripApiPrefix(incomingUrl.pathname)
  const upstreamPath = `${strippedPath}${incomingUrl.search}`

  const method = request.method.toUpperCase()
  const hasBody = method !== 'GET' && method !== 'HEAD'
  const rawBody = hasBody ? await request.arrayBuffer() : undefined

  const headers = buildUpstreamHeaders(request, incomingUrl)
  const upstreamResponse = await fetchApiUpstream({
    path: upstreamPath,
    method,
    headers,
    body: rawBody,
    apiBindingOverride,
    apiOriginOverride,
  })

  const responseHeaders = new Headers(upstreamResponse.headers)
  const hasSetCookie = copySetCookieHeaders(upstreamResponse.headers, responseHeaders)
  if (isAuthRoutePath(incomingUrl.pathname) || hasSetCookie) {
    responseHeaders.set('Cache-Control', 'private, no-store')
    responseHeaders.set('Pragma', 'no-store')
  }

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  })
}
